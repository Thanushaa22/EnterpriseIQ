import crypto from 'node:crypto';
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import { documentChunks, documents, knowledgeBases } from '../../src/db/schema.ts';
import { AppError, ForbiddenError, NotFoundError } from '../middleware/errorHandler.ts';
import { recordAuditLog } from './audit.service.ts';
import type { AuthenticatedContext, RequestMeta } from './auth.service.ts';
import type { ChunkingStrategyName } from './chunking.service.ts';
import type { CanonicalRoleName } from './rbac.service.ts';

function slugifyName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'knowledge-base';
}

export function canUserAccessKnowledgeBase(
  auth: AuthenticatedContext,
  kb: { organizationId: string; visibility: string; allowedRoles: string[]; createdBy: string | null },
): boolean {
  if (kb.organizationId !== auth.organization.id && auth.role.name !== 'super_admin') {
    return false;
  }
  if (auth.role.name === 'super_admin' || auth.role.name === 'org_admin') {
    return true;
  }
  if (kb.visibility === 'private') {
    return kb.createdBy === auth.user.id;
  }
  return kb.allowedRoles.includes(auth.role.name);
}

/**
 * Computes the exact set of Knowledge Base IDs accessible to the current user
 * BEFORE any document query, vector search, or BM25 query runs.
 */
export async function getAccessibleKnowledgeBaseIds(
  auth: AuthenticatedContext,
  requestedKbIds?: string[],
): Promise<string[]> {
  try {
    const orgKbs = await db
      .select({
        id: knowledgeBases.id,
        organizationId: knowledgeBases.organizationId,
        visibility: knowledgeBases.visibility,
        allowedRoles: knowledgeBases.allowedRoles,
        createdBy: knowledgeBases.createdBy,
      })
      .from(knowledgeBases)
      .where(eq(knowledgeBases.organizationId, auth.organization.id));

    const permitted = orgKbs.filter((kb) => canUserAccessKnowledgeBase(auth, kb));
    const permittedIds = new Set(permitted.map((kb) => kb.id));

    if (requestedKbIds && requestedKbIds.length > 0) {
      return requestedKbIds.filter((id) => permittedIds.has(id));
    }
    return Array.from(permittedIds);
  } catch (error) {
    console.error('[KB] Failed to resolve accessible knowledge bases:', error);
    throw new AppError('Unable to verify knowledge base permissions', 500, 'DB_QUERY_FAILED');
  }
}

export async function listKnowledgeBases(auth: AuthenticatedContext) {
  try {
    const rows = await db
      .select()
      .from(knowledgeBases)
      .where(eq(knowledgeBases.organizationId, auth.organization.id))
      .orderBy(desc(knowledgeBases.updatedAt));

    const accessible = rows.filter((kb) => canUserAccessKnowledgeBase(auth, kb));
    if (accessible.length === 0) return [];

    const kbIds = accessible.map((kb) => kb.id);

    const docStats = await db
      .select({
        knowledgeBaseId: documents.knowledgeBaseId,
        documentCount: count(documents.id),
        indexedCount: sql<number>`count(*) filter (where ${documents.processingStatus} = 'indexed')`,
      })
      .from(documents)
      .where(
        and(
          eq(documents.organizationId, auth.organization.id),
          inArray(documents.knowledgeBaseId, kbIds),
        ),
      )
      .groupBy(documents.knowledgeBaseId);

    const chunkStats = await db
      .select({
        knowledgeBaseId: documentChunks.knowledgeBaseId,
        chunkCount: count(documentChunks.id),
      })
      .from(documentChunks)
      .where(
        and(
          eq(documentChunks.organizationId, auth.organization.id),
          inArray(documentChunks.knowledgeBaseId, kbIds),
        ),
      )
      .groupBy(documentChunks.knowledgeBaseId);

    const docMap = new Map(docStats.map((d) => [d.knowledgeBaseId, d]));
    const chunkMap = new Map(chunkStats.map((c) => [c.knowledgeBaseId, Number(c.chunkCount)]));

    return accessible.map((kb) => {
      const ds = docMap.get(kb.id);
      return {
        ...kb,
        createdAt: kb.createdAt.toISOString(),
        updatedAt: kb.updatedAt.toISOString(),
        documentCount: Number(ds?.documentCount ?? 0),
        indexedDocumentCount: Number(ds?.indexedCount ?? 0),
        chunkCount: chunkMap.get(kb.id) ?? 0,
      };
    });
  } catch (error) {
    console.error('[KB] Failed to list knowledge bases:', error);
    throw new AppError('Unable to load knowledge bases', 500, 'KB_LIST_FAILED');
  }
}

export async function getKnowledgeBaseById(auth: AuthenticatedContext, kbId: string) {
  try {
    const [kb] = await db
      .select()
      .from(knowledgeBases)
      .where(
        and(
          eq(knowledgeBases.id, kbId),
          eq(knowledgeBases.organizationId, auth.organization.id),
        ),
      )
      .limit(1);

    if (!kb) {
      throw new NotFoundError('Knowledge base not found');
    }
    if (!canUserAccessKnowledgeBase(auth, kb)) {
      throw new ForbiddenError('You are not authorized to access this knowledge base');
    }

    const kbDocs = await db
      .select({
        id: documents.id,
        title: documents.title,
        fileName: documents.fileName,
        mimeType: documents.mimeType,
        fileSizeBytes: documents.fileSizeBytes,
        category: documents.category,
        tags: documents.tags,
        processingStatus: documents.processingStatus,
        pageCount: documents.pageCount,
        chunkCount: documents.chunkCount,
        currentVersion: documents.currentVersion,
        createdAt: documents.createdAt,
        updatedAt: documents.updatedAt,
      })
      .from(documents)
      .where(
        and(
          eq(documents.organizationId, auth.organization.id),
          eq(documents.knowledgeBaseId, kb.id),
        ),
      )
      .orderBy(desc(documents.updatedAt));

    return {
      ...kb,
      createdAt: kb.createdAt.toISOString(),
      updatedAt: kb.updatedAt.toISOString(),
      documents: kbDocs.map((d) => ({
        ...d,
        createdAt: d.createdAt.toISOString(),
        updatedAt: d.updatedAt.toISOString(),
      })),
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('[KB] Failed to fetch knowledge base:', error);
    throw new AppError('Unable to retrieve knowledge base', 500, 'KB_FETCH_FAILED');
  }
}

export async function createKnowledgeBase(
  auth: AuthenticatedContext,
  input: {
    name: string;
    description?: string;
    department?: string;
    visibility?: 'organization' | 'restricted' | 'private';
    allowedRoles?: CanonicalRoleName[];
    tags?: string[];
    chunkingStrategy?: ChunkingStrategyName;
  },
  meta: RequestMeta = {},
) {
  const baseSlug = slugifyName(input.name);
  let slug = baseSlug;

  try {
    const existing = await db
      .select({ id: knowledgeBases.id })
      .from(knowledgeBases)
      .where(
        and(
          eq(knowledgeBases.organizationId, auth.organization.id),
          eq(knowledgeBases.slug, slug),
        ),
      )
      .limit(1);

    if (existing.length > 0) {
      slug = `${baseSlug}-${crypto.randomBytes(2).toString('hex')}`;
    }

    const visibility = input.visibility ?? 'organization';
    const defaultRoles: CanonicalRoleName[] =
      visibility === 'restricted'
        ? ['super_admin', 'org_admin', 'manager']
        : ['super_admin', 'org_admin', 'manager', 'employee'];

    const allowedRoles = Array.from(
      new Set<string>([
        'super_admin',
        'org_admin',
        ...(input.allowedRoles && input.allowedRoles.length > 0 ? input.allowedRoles : defaultRoles),
      ]),
    );

    const [created] = await db
      .insert(knowledgeBases)
      .values({
        organizationId: auth.organization.id,
        createdBy: auth.user.id,
        name: input.name.trim(),
        slug,
        description: input.description?.trim() ?? '',
        department: input.department?.trim() || 'General',
        visibility,
        allowedRoles,
        tags: input.tags ?? [],
        chunkingStrategy: input.chunkingStrategy ?? 'recursive_character',
      })
      .returning();

    await recordAuditLog({
      organizationId: auth.organization.id,
      userId: auth.user.id,
      action: 'knowledge_base.created',
      resourceType: 'knowledge_base',
      resourceId: created.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      details: { name: created.name, visibility, allowedRoles },
    });

    return {
      ...created,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
      documentCount: 0,
      indexedDocumentCount: 0,
      chunkCount: 0,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('[KB] Create failed:', error);
    throw new AppError('Unable to create knowledge base', 500, 'KB_CREATE_FAILED');
  }
}

export async function updateKnowledgeBase(
  auth: AuthenticatedContext,
  kbId: string,
  input: {
    name?: string;
    description?: string;
    department?: string;
    visibility?: 'organization' | 'restricted' | 'private';
    allowedRoles?: CanonicalRoleName[];
    tags?: string[];
    chunkingStrategy?: ChunkingStrategyName;
  },
  meta: RequestMeta = {},
) {
  try {
    const [existing] = await db
      .select()
      .from(knowledgeBases)
      .where(
        and(
          eq(knowledgeBases.id, kbId),
          eq(knowledgeBases.organizationId, auth.organization.id),
        ),
      )
      .limit(1);

    if (!existing) throw new NotFoundError('Knowledge base not found');

    const updateValues: Partial<typeof knowledgeBases.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (input.name !== undefined) updateValues.name = input.name.trim();
    if (input.description !== undefined) updateValues.description = input.description.trim();
    if (input.department !== undefined) updateValues.department = input.department.trim();
    if (input.visibility !== undefined) updateValues.visibility = input.visibility;
    if (input.allowedRoles !== undefined) {
      updateValues.allowedRoles = Array.from(
        new Set<string>(['super_admin', 'org_admin', ...input.allowedRoles]),
      );
    }
    if (input.tags !== undefined) updateValues.tags = input.tags;
    if (input.chunkingStrategy !== undefined) {
      updateValues.chunkingStrategy = input.chunkingStrategy;
    }

    const [updated] = await db
      .update(knowledgeBases)
      .set(updateValues)
      .where(
        and(
          eq(knowledgeBases.id, kbId),
          eq(knowledgeBases.organizationId, auth.organization.id),
        ),
      )
      .returning();

    await recordAuditLog({
      organizationId: auth.organization.id,
      userId: auth.user.id,
      action: 'knowledge_base.updated',
      resourceType: 'knowledge_base',
      resourceId: kbId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      details: { updatedFields: Object.keys(input) },
    });

    return {
      ...updated,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('[KB] Update failed:', error);
    throw new AppError('Unable to update knowledge base', 500, 'KB_UPDATE_FAILED');
  }
}

export async function deleteKnowledgeBase(
  auth: AuthenticatedContext,
  kbId: string,
  meta: RequestMeta = {},
): Promise<{ deleted: true; id: string }> {
  try {
    const [existing] = await db
      .select()
      .from(knowledgeBases)
      .where(
        and(
          eq(knowledgeBases.id, kbId),
          eq(knowledgeBases.organizationId, auth.organization.id),
        ),
      )
      .limit(1);

    if (!existing) throw new NotFoundError('Knowledge base not found');

    await db
      .delete(knowledgeBases)
      .where(
        and(
          eq(knowledgeBases.id, kbId),
          eq(knowledgeBases.organizationId, auth.organization.id),
        ),
      );

    await recordAuditLog({
      organizationId: auth.organization.id,
      userId: auth.user.id,
      action: 'knowledge_base.deleted',
      resourceType: 'knowledge_base',
      resourceId: kbId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      details: { name: existing.name },
    });

    return { deleted: true, id: kbId };
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('[KB] Delete failed:', error);
    throw new AppError('Unable to delete knowledge base', 500, 'KB_DELETE_FAILED');
  }
}
