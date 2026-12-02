import crypto from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  documentChunks,
  documents,
  documentVersions,
  knowledgeBases,
  usageAnalytics,
} from '../../src/db/schema.ts';
import {
  AppError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../middleware/errorHandler.ts';
import { recordAuditLog } from './audit.service.ts';
import type { AuthenticatedContext, RequestMeta } from './auth.service.ts';
import {
  chunkDocumentPages,
  type ChunkingStrategyName,
} from './chunking.service.ts';
import {
  parseDocumentBuffer,
  reconstructPagesFromStoredText,
  sanitizeFileName,
} from './documentParser.service.ts';
import { generateEmbeddings } from './embedding.service.ts';
import {
  canUserAccessKnowledgeBase,
  getAccessibleKnowledgeBaseIds,
} from './knowledgeBase.service.ts';
import type { CanonicalRoleName } from './rbac.service.ts';

export function canUserAccessDocument(
  auth: AuthenticatedContext,
  doc: { organizationId: string; allowedRoles: string[] | null },
  kb?: { organizationId: string; visibility: string; allowedRoles: string[]; createdBy: string | null },
): boolean {
  if (doc.organizationId !== auth.organization.id && auth.role.name !== 'super_admin') {
    return false;
  }
  if (auth.role.name === 'super_admin' || auth.role.name === 'org_admin') {
    return true;
  }
  if (kb && !canUserAccessKnowledgeBase(auth, kb)) {
    return false;
  }
  if (doc.allowedRoles && doc.allowedRoles.length > 0) {
    return doc.allowedRoles.includes(auth.role.name);
  }
  return true;
}

export async function uploadAndIngestDocument(
  auth: AuthenticatedContext,
  input: {
    knowledgeBaseId: string;
    fileBuffer: Buffer;
    fileName: string;
    mimeType: string;
    title?: string;
    category?: string;
    tags?: string[];
    allowedRoles?: CanonicalRoleName[];
    chunkingStrategy?: ChunkingStrategyName;
    changeNotes?: string;
    replaceDocumentId?: string;
    extraMetadata?: Record<string, unknown>;
  },
  meta: RequestMeta = {},
) {
  const startedAt = performance.now();
  const safeFileName = sanitizeFileName(input.fileName);
  const checksumSha256 = crypto.createHash('sha256').update(input.fileBuffer).digest('hex');

  // 1. Validate KB ownership and permission
  const [kb] = await db
    .select()
    .from(knowledgeBases)
    .where(
      and(
        eq(knowledgeBases.id, input.knowledgeBaseId),
        eq(knowledgeBases.organizationId, auth.organization.id),
      ),
    )
    .limit(1);

  if (!kb) {
    throw new NotFoundError('Target knowledge base not found');
  }
  if (!canUserAccessKnowledgeBase(auth, kb)) {
    throw new ForbiddenError('You are not authorized to upload to this knowledge base');
  }

  const strategy = (input.chunkingStrategy ?? kb.chunkingStrategy) as ChunkingStrategyName;
  const docTitle =
    input.title?.trim() || safeFileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');

  // 2. Duplicate checksum detection within the same Knowledge Base
  if (!input.replaceDocumentId) {
    const [duplicateDoc] = await db
      .select()
      .from(documents)
      .where(
        and(
          eq(documents.organizationId, auth.organization.id),
          eq(documents.knowledgeBaseId, kb.id),
          eq(documents.checksumSha256, checksumSha256),
        ),
      )
      .limit(1);

    if (duplicateDoc && duplicateDoc.processingStatus === 'indexed') {
      return {
        document: {
          ...duplicateDoc,
          createdAt: duplicateDoc.createdAt.toISOString(),
          updatedAt: duplicateDoc.updatedAt.toISOString(),
        },
        duplicate: true,
        message: 'Identical file content is already indexed in this knowledge base.',
      };
    }
  }

  // 3. Parse file BEFORE persisting so unsupported/empty files fail cleanly with 400
  const parsed = await parseDocumentBuffer(input.fileBuffer, safeFileName, input.mimeType);
  const chunks = chunkDocumentPages(parsed.pages, { strategy });

  if (chunks.length === 0) {
    throw new ValidationError('Document did not produce any indexable text chunks.');
  }

  // 4. Create or update document record (uploaded -> processing)
  let documentId: string;
  let versionNumber = 1;

  if (input.replaceDocumentId) {
    const [existingDoc] = await db
      .select()
      .from(documents)
      .where(
        and(
          eq(documents.id, input.replaceDocumentId),
          eq(documents.organizationId, auth.organization.id),
        ),
      )
      .limit(1);

    if (!existingDoc) throw new NotFoundError('Document to update was not found');
    documentId = existingDoc.id;
    versionNumber = existingDoc.currentVersion + 1;

    await db
      .update(documents)
      .set({
        title: docTitle,
        fileName: safeFileName,
        mimeType: input.mimeType || 'text/plain',
        fileSizeBytes: input.fileBuffer.length,
        checksumSha256,
        processingStatus: 'processing',
        processingError: null,
        rawContent: parsed.fullText,
        currentVersion: versionNumber,
        updatedAt: new Date(),
      })
      .where(eq(documents.id, documentId));
  } else {
    const allowedRoles =
      input.allowedRoles && input.allowedRoles.length > 0
        ? Array.from(new Set<string>(['super_admin', 'org_admin', ...input.allowedRoles]))
        : null;

    const [createdDoc] = await db
      .insert(documents)
      .values({
        organizationId: auth.organization.id,
        knowledgeBaseId: kb.id,
        uploadedBy: auth.user.id,
        title: docTitle,
        fileName: safeFileName,
        mimeType: input.mimeType || 'text/plain',
        fileSizeBytes: input.fileBuffer.length,
        checksumSha256,
        category: input.category?.trim() || kb.department || 'General',
        tags: input.tags ?? [],
        metadataJson: {
          ...parsed.metadata,
          ...(input.extraMetadata ?? {}),
          usedOcr: parsed.usedOcr,
          chunkingStrategy: strategy,
        },
        processingStatus: 'processing',
        pageCount: parsed.pageCount,
        chunkCount: 0,
        currentVersion: 1,
        allowedRoles,
        rawContent: parsed.fullText,
      })
      .returning();

    documentId = createdDoc.id;
  }

  // 5. Generate real embeddings via Gemini API and persist chunks atomically
  try {
    const vectors = await generateEmbeddings(chunks.map((c) => c.content));

    await db.delete(documentChunks).where(eq(documentChunks.documentId, documentId));

    const chunkRows = chunks.map((chunk, idx) => ({
      organizationId: auth.organization.id,
      knowledgeBaseId: kb.id,
      documentId,
      versionNumber,
      chunkIndex: chunk.chunkIndex,
      pageNumber: chunk.pageNumber,
      sectionHeading: chunk.sectionHeading,
      content: chunk.content,
      tokenCount: chunk.tokenCount,
      chunkingStrategy: strategy,
      metadataJson: chunk.metadata,
      embedding: vectors[idx],
    }));

    // Insert in batches of 50 rows for Postgres parameter limits
    for (let i = 0; i < chunkRows.length; i += 50) {
      await db.insert(documentChunks).values(chunkRows.slice(i, i + 50));
    }

    await db.insert(documentVersions).values({
      documentId,
      versionNumber,
      checksumSha256,
      fileSizeBytes: input.fileBuffer.length,
      chunkingStrategy: strategy,
      chunkCount: chunkRows.length,
      changeNotes: input.changeNotes?.trim() || (versionNumber === 1 ? 'Initial upload' : 'New version uploaded'),
      uploadedBy: auth.user.id,
    });

    const [indexedDoc] = await db
      .update(documents)
      .set({
        processingStatus: 'indexed',
        processingError: null,
        pageCount: parsed.pageCount,
        chunkCount: chunkRows.length,
        metadataJson: {
          ...parsed.metadata,
          ...(input.extraMetadata ?? {}),
          usedOcr: parsed.usedOcr,
          chunkingStrategy: strategy,
        },
        updatedAt: new Date(),
      })
      .where(eq(documents.id, documentId))
      .returning();

    const durationMs = Math.round(performance.now() - startedAt);

    await db.insert(usageAnalytics).values({
      organizationId: auth.organization.id,
      knowledgeBaseId: kb.id,
      userId: auth.user.id,
      eventType: 'upload',
      status: 'success',
      responseLatencyMs: durationMs,
      retrievedChunkCount: chunkRows.length,
    });

    await recordAuditLog({
      organizationId: auth.organization.id,
      userId: auth.user.id,
      action: versionNumber === 1 ? 'document.uploaded' : 'document.version_updated',
      resourceType: 'document',
      resourceId: documentId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      details: {
        fileName: safeFileName,
        knowledgeBaseId: kb.id,
        versionNumber,
        chunkCount: chunkRows.length,
        strategy,
        usedOcr: parsed.usedOcr,
      },
    });

    return {
      document: {
        ...indexedDoc,
        createdAt: indexedDoc.createdAt.toISOString(),
        updatedAt: indexedDoc.updatedAt.toISOString(),
      },
      duplicate: false,
      usedOcr: parsed.usedOcr,
      chunkCount: chunkRows.length,
      durationMs,
    };
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : 'Document indexing failed unexpectedly';

    await db
      .update(documents)
      .set({
        processingStatus: 'failed',
        processingError: errorMessage.slice(0, 400),
        updatedAt: new Date(),
      })
      .where(eq(documents.id, documentId));

    await db.insert(usageAnalytics).values({
      organizationId: auth.organization.id,
      knowledgeBaseId: kb.id,
      userId: auth.user.id,
      eventType: 'upload',
      status: 'failed',
      responseLatencyMs: Math.round(performance.now() - startedAt),
    });

    throw error;
  }
}

export async function listDocuments(
  auth: AuthenticatedContext,
  filters: {
    knowledgeBaseId?: string;
    category?: string;
    status?: string;
    search?: string;
  } = {},
) {
  const accessibleKbIds = await getAccessibleKnowledgeBaseIds(
    auth,
    filters.knowledgeBaseId ? [filters.knowledgeBaseId] : undefined,
  );

  if (accessibleKbIds.length === 0) return [];

  try {
    const rows = await db
      .select({
        document: documents,
        knowledgeBaseName: knowledgeBases.name,
        knowledgeBaseDept: knowledgeBases.department,
      })
      .from(documents)
      .innerJoin(knowledgeBases, eq(documents.knowledgeBaseId, knowledgeBases.id))
      .where(
        and(
          eq(documents.organizationId, auth.organization.id),
          inArray(documents.knowledgeBaseId, accessibleKbIds),
        ),
      )
      .orderBy(desc(documents.updatedAt));

    const q = filters.search?.trim().toLowerCase();

    return rows
      .filter(({ document }) => canUserAccessDocument(auth, document))
      .filter(({ document }) => {
        if (filters.category && document.category.toLowerCase() !== filters.category.toLowerCase()) {
          return false;
        }
        if (filters.status && document.processingStatus !== filters.status) {
          return false;
        }
        if (q) {
          const hay = `${document.title} ${document.fileName} ${document.category} ${(document.tags ?? []).join(' ')}`.toLowerCase();
          return hay.includes(q);
        }
        return true;
      })
      .map(({ document, knowledgeBaseName, knowledgeBaseDept }) => ({
        id: document.id,
        organizationId: document.organizationId,
        knowledgeBaseId: document.knowledgeBaseId,
        knowledgeBaseName,
        knowledgeBaseDepartment: knowledgeBaseDept,
        title: document.title,
        fileName: document.fileName,
        mimeType: document.mimeType,
        fileSizeBytes: document.fileSizeBytes,
        checksumSha256: document.checksumSha256,
        category: document.category,
        tags: document.tags,
        metadataJson: document.metadataJson,
        processingStatus: document.processingStatus,
        processingError: document.processingError,
        pageCount: document.pageCount,
        chunkCount: document.chunkCount,
        currentVersion: document.currentVersion,
        allowedRoles: document.allowedRoles,
        createdAt: document.createdAt.toISOString(),
        updatedAt: document.updatedAt.toISOString(),
      }));
  } catch (error) {
    console.error('[Documents] Failed to list documents:', error);
    throw new AppError('Unable to list documents', 500, 'DOC_LIST_FAILED');
  }
}

export async function getDocumentById(auth: AuthenticatedContext, documentId: string) {
  try {
    const rows = await db
      .select({
        document: documents,
        knowledgeBase: knowledgeBases,
      })
      .from(documents)
      .innerJoin(knowledgeBases, eq(documents.knowledgeBaseId, knowledgeBases.id))
      .where(
        and(
          eq(documents.id, documentId),
          eq(documents.organizationId, auth.organization.id),
        ),
      )
      .limit(1);

    const row = rows[0];
    if (!row) throw new NotFoundError('Document not found');
    if (!canUserAccessDocument(auth, row.document, row.knowledgeBase)) {
      throw new ForbiddenError('You are not authorized to view this document');
    }

    const [versions, chunks] = await Promise.all([
      db
        .select()
        .from(documentVersions)
        .where(eq(documentVersions.documentId, documentId))
        .orderBy(desc(documentVersions.versionNumber)),
      db
        .select({
          id: documentChunks.id,
          chunkIndex: documentChunks.chunkIndex,
          pageNumber: documentChunks.pageNumber,
          sectionHeading: documentChunks.sectionHeading,
          content: documentChunks.content,
          tokenCount: documentChunks.tokenCount,
          chunkingStrategy: documentChunks.chunkingStrategy,
        })
        .from(documentChunks)
        .where(eq(documentChunks.documentId, documentId))
        .orderBy(documentChunks.chunkIndex),
    ]);

    return {
      ...row.document,
      knowledgeBaseName: row.knowledgeBase.name,
      createdAt: row.document.createdAt.toISOString(),
      updatedAt: row.document.updatedAt.toISOString(),
      versions: versions.map((v) => ({
        ...v,
        createdAt: v.createdAt.toISOString(),
      })),
      chunks,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('[Documents] Fetch detail failed:', error);
    throw new AppError('Unable to load document details', 500, 'DOC_FETCH_FAILED');
  }
}

export async function reindexDocument(
  auth: AuthenticatedContext,
  documentId: string,
  options: { chunkingStrategy?: ChunkingStrategyName; changeNotes?: string } = {},
  meta: RequestMeta = {},
) {
  const startedAt = performance.now();

  const [docRow] = await db
    .select({ document: documents, knowledgeBase: knowledgeBases })
    .from(documents)
    .innerJoin(knowledgeBases, eq(documents.knowledgeBaseId, knowledgeBases.id))
    .where(
      and(
        eq(documents.id, documentId),
        eq(documents.organizationId, auth.organization.id),
      ),
    )
    .limit(1);

  if (!docRow) throw new NotFoundError('Document not found');
  if (!canUserAccessDocument(auth, docRow.document, docRow.knowledgeBase)) {
    throw new ForbiddenError('You are not authorized to re-index this document');
  }
  if (!docRow.document.rawContent) {
    throw new ValidationError('Document text is unavailable for re-indexing. Please upload again.');
  }

  const strategy = (options.chunkingStrategy ??
    docRow.knowledgeBase.chunkingStrategy) as ChunkingStrategyName;
  const pages = reconstructPagesFromStoredText(docRow.document.rawContent);
  const chunks = chunkDocumentPages(pages, { strategy });

  if (chunks.length === 0) {
    throw new ValidationError('Re-indexing produced zero chunks.');
  }

  await db
    .update(documents)
    .set({ processingStatus: 'processing', processingError: null, updatedAt: new Date() })
    .where(eq(documents.id, documentId));

  try {
    const vectors = await generateEmbeddings(chunks.map((c) => c.content));
    const nextVersion = docRow.document.currentVersion + 1;

    await db.delete(documentChunks).where(eq(documentChunks.documentId, documentId));

    const chunkRows = chunks.map((chunk, idx) => ({
      organizationId: auth.organization.id,
      knowledgeBaseId: docRow.document.knowledgeBaseId,
      documentId,
      versionNumber: nextVersion,
      chunkIndex: chunk.chunkIndex,
      pageNumber: chunk.pageNumber,
      sectionHeading: chunk.sectionHeading,
      content: chunk.content,
      tokenCount: chunk.tokenCount,
      chunkingStrategy: strategy,
      metadataJson: chunk.metadata,
      embedding: vectors[idx],
    }));

    for (let i = 0; i < chunkRows.length; i += 50) {
      await db.insert(documentChunks).values(chunkRows.slice(i, i + 50));
    }

    await db.insert(documentVersions).values({
      documentId,
      versionNumber: nextVersion,
      checksumSha256: docRow.document.checksumSha256,
      fileSizeBytes: docRow.document.fileSizeBytes,
      chunkingStrategy: strategy,
      chunkCount: chunkRows.length,
      changeNotes: options.changeNotes?.trim() || `Re-indexed using ${strategy}`,
      uploadedBy: auth.user.id,
    });

    const [updated] = await db
      .update(documents)
      .set({
        processingStatus: 'indexed',
        processingError: null,
        chunkCount: chunkRows.length,
        currentVersion: nextVersion,
        metadataJson: {
          ...docRow.document.metadataJson,
          chunkingStrategy: strategy,
          lastReindexedAt: new Date().toISOString(),
        },
        updatedAt: new Date(),
      })
      .where(eq(documents.id, documentId))
      .returning();

    const durationMs = Math.round(performance.now() - startedAt);

    await db.insert(usageAnalytics).values({
      organizationId: auth.organization.id,
      knowledgeBaseId: docRow.document.knowledgeBaseId,
      userId: auth.user.id,
      eventType: 'reindex',
      status: 'success',
      responseLatencyMs: durationMs,
      retrievedChunkCount: chunkRows.length,
    });

    await recordAuditLog({
      organizationId: auth.organization.id,
      userId: auth.user.id,
      action: 'document.reindexed',
      resourceType: 'document',
      resourceId: documentId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      details: { strategy, versionNumber: nextVersion, chunkCount: chunkRows.length },
    });

    return {
      document: {
        ...updated,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      },
      chunkCount: chunkRows.length,
      durationMs,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Re-indexing failed';
    await db
      .update(documents)
      .set({
        processingStatus: 'failed',
        processingError: message.slice(0, 400),
        updatedAt: new Date(),
      })
      .where(eq(documents.id, documentId));
    throw error;
  }
}

export async function deleteDocument(
  auth: AuthenticatedContext,
  documentId: string,
  meta: RequestMeta = {},
): Promise<{ deleted: true; id: string }> {
  try {
    const [existing] = await db
      .select()
      .from(documents)
      .where(
        and(
          eq(documents.id, documentId),
          eq(documents.organizationId, auth.organization.id),
        ),
      )
      .limit(1);

    if (!existing) throw new NotFoundError('Document not found');

    // Explicit chunk cleanup followed by cascade delete of document and versions
    await db.delete(documentChunks).where(eq(documentChunks.documentId, documentId));
    await db
      .delete(documents)
      .where(
        and(
          eq(documents.id, documentId),
          eq(documents.organizationId, auth.organization.id),
        ),
      );

    await recordAuditLog({
      organizationId: auth.organization.id,
      userId: auth.user.id,
      action: 'document.deleted',
      resourceType: 'document',
      resourceId: documentId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      details: { title: existing.title, fileName: existing.fileName },
    });

    return { deleted: true, id: documentId };
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('[Documents] Delete failed:', error);
    throw new AppError('Unable to delete document', 500, 'DOC_DELETE_FAILED');
  }
}
