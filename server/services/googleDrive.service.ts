import { and, eq, sql } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import { documents } from '../../src/db/schema.ts';
import { env } from '../config/env.ts';
import {
  AppError,
  UnauthorizedError,
  ValidationError,
} from '../middleware/errorHandler.ts';
import { recordAuditLog } from './audit.service.ts';
import type { AuthenticatedContext, RequestMeta } from './auth.service.ts';
import type { ChunkingStrategyName } from './chunking.service.ts';
import { uploadAndIngestDocument } from './document.service.ts';
import type { CanonicalRoleName } from './rbac.service.ts';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_FILE_ID_REGEX = /^[a-zA-Z0-9_-]{8,128}$/;

const EXPORT_MIME_MAP: Record<
  string,
  { exportMime: string; extension: string; targetMime: string; label: string }
> = {
  'application/vnd.google-apps.document': {
    exportMime: 'text/plain',
    extension: '.txt',
    targetMime: 'text/plain',
    label: 'Google Doc',
  },
  'application/vnd.google-apps.spreadsheet': {
    exportMime: 'text/csv',
    extension: '.csv',
    targetMime: 'text/csv',
    label: 'Google Sheet',
  },
  'application/vnd.google-apps.presentation': {
    exportMime: 'text/plain',
    extension: '.txt',
    targetMime: 'text/plain',
    label: 'Google Slides',
  },
};

const SUPPORTED_DIRECT_MIMES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
  'text/markdown',
  'text/x-markdown',
]);

export interface GoogleDriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  fileTypeLabel: string;
  sizeBytes: number | null;
  modifiedTime: string | null;
  webViewLink: string | null;
  alreadyImported: boolean;
  existingDocumentId: string | null;
  existingKnowledgeBaseId: string | null;
  lastSyncedAt: string | null;
}

function getFileTypeLabel(mimeType: string): string {
  if (EXPORT_MIME_MAP[mimeType]) return EXPORT_MIME_MAP[mimeType].label;
  if (mimeType === 'application/pdf') return 'PDF';
  if (mimeType.includes('wordprocessingml')) return 'DOCX';
  if (mimeType.includes('presentationml')) return 'PPTX';
  if (mimeType === 'text/csv') return 'CSV';
  if (mimeType.includes('markdown')) return 'Markdown';
  return 'Text';
}

function assertValidDriveToken(accessToken: string | undefined): string {
  const token = accessToken?.trim();
  if (!token || token.length < 20) {
    throw new UnauthorizedError(
      'Google Drive connection token is missing or expired. Please reconnect Google Drive.',
    );
  }
  return token;
}

async function driveFetch(path: string, accessToken: string): Promise<Response> {
  const url = `${DRIVE_API_BASE}${path}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (res.status === 401 || res.status === 403) {
    throw new UnauthorizedError(
      'Google Drive authorization expired or lacks permission. Please reconnect Google Drive.',
    );
  }

  return res;
}

export async function listGoogleDriveFiles(
  auth: AuthenticatedContext,
  accessToken: string,
  options: { query?: string; pageSize?: number } = {},
): Promise<{ files: GoogleDriveFileItem[] }> {
  const token = assertValidDriveToken(accessToken);
  const pageSize = Math.max(1, Math.min(50, options.pageSize ?? 25));

  const supportedMimes = [
    ...Object.keys(EXPORT_MIME_MAP),
    ...Array.from(SUPPORTED_DIRECT_MIMES),
  ];
  const mimeClause = supportedMimes.map((m) => `mimeType='${m}'`).join(' or ');

  const queryParts = ['trashed = false', `(${mimeClause})`];
  if (options.query?.trim()) {
    const escaped = options.query.trim().replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    queryParts.push(`name contains '${escaped}'`);
  }

  const params = new URLSearchParams({
    q: queryParts.join(' and '),
    pageSize: String(pageSize),
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,mimeType,size,modifiedTime,webViewLink)',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });

  const response = await driveFetch(`/files?${params.toString()}`, token);
  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new AppError(
      `Google Drive listing failed (${response.status}): ${errText.slice(0, 200)}`,
      502,
      'GOOGLE_DRIVE_LIST_FAILED',
    );
  }

  const payload = (await response.json()) as {
    files?: Array<{
      id: string;
      name: string;
      mimeType: string;
      size?: string;
      modifiedTime?: string;
      webViewLink?: string;
    }>;
  };

  const driveFiles = payload.files ?? [];

  // Look up already-imported Drive files within this organization
  const importedDocs = await db
    .select({
      id: documents.id,
      knowledgeBaseId: documents.knowledgeBaseId,
      metadataJson: documents.metadataJson,
      updatedAt: documents.updatedAt,
    })
    .from(documents)
    .where(
      and(
        eq(documents.organizationId, auth.organization.id),
        sql`${documents.metadataJson}->>'googleDriveFileId' IS NOT NULL`,
      ),
    );

  const importedByDriveId = new Map<
    string,
    { id: string; knowledgeBaseId: string; updatedAt: Date }
  >();
  for (const doc of importedDocs) {
    const driveId = doc.metadataJson?.googleDriveFileId;
    if (typeof driveId === 'string') {
      importedByDriveId.set(driveId, {
        id: doc.id,
        knowledgeBaseId: doc.knowledgeBaseId,
        updatedAt: doc.updatedAt,
      });
    }
  }

  return {
    files: driveFiles.map((f) => {
      const existing = importedByDriveId.get(f.id);
      return {
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        fileTypeLabel: getFileTypeLabel(f.mimeType),
        sizeBytes: f.size ? Number(f.size) : null,
        modifiedTime: f.modifiedTime ?? null,
        webViewLink: f.webViewLink ?? null,
        alreadyImported: Boolean(existing),
        existingDocumentId: existing?.id ?? null,
        existingKnowledgeBaseId: existing?.knowledgeBaseId ?? null,
        lastSyncedAt: existing ? existing.updatedAt.toISOString() : null,
      };
    }),
  };
}

export async function importGoogleDriveFiles(
  auth: AuthenticatedContext,
  accessToken: string,
  input: {
    fileIds: string[];
    knowledgeBaseId: string;
    category?: string;
    tags?: string[];
    allowedRoles?: CanonicalRoleName[];
    chunkingStrategy?: ChunkingStrategyName;
  },
  meta: RequestMeta = {},
) {
  const token = assertValidDriveToken(accessToken);
  const maxBytes = env.MAX_UPLOAD_FILE_SIZE_MB * 1024 * 1024;

  if (!input.fileIds.length || input.fileIds.length > 10) {
    throw new ValidationError('Select between 1 and 10 Google Drive files to import.');
  }

  for (const fileId of input.fileIds) {
    if (!DRIVE_FILE_ID_REGEX.test(fileId)) {
      throw new ValidationError(`Invalid Google Drive file identifier: ${fileId}`);
    }
  }

  const results: Array<{
    driveFileId: string;
    fileName: string;
    status: 'indexed' | 'updated' | 'duplicate' | 'failed';
    documentId?: string;
    chunkCount?: number;
    message?: string;
  }> = [];

  for (const fileId of input.fileIds) {
    try {
      const metaRes = await driveFetch(
        `/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,modifiedTime,webViewLink&supportsAllDrives=true`,
        token,
      );
      if (!metaRes.ok) {
        results.push({
          driveFileId: fileId,
          fileName: fileId,
          status: 'failed',
          message: `Unable to read file metadata (${metaRes.status})`,
        });
        continue;
      }

      const fileMeta = (await metaRes.json()) as {
        id: string;
        name: string;
        mimeType: string;
        size?: string;
        modifiedTime?: string;
        webViewLink?: string;
      };

      const exportSpec = EXPORT_MIME_MAP[fileMeta.mimeType];
      if (!exportSpec && !SUPPORTED_DIRECT_MIMES.has(fileMeta.mimeType)) {
        results.push({
          driveFileId: fileId,
          fileName: fileMeta.name,
          status: 'failed',
          message: `Unsupported Drive file type: ${fileMeta.mimeType}`,
        });
        continue;
      }

      if (fileMeta.size && Number(fileMeta.size) > maxBytes) {
        results.push({
          driveFileId: fileId,
          fileName: fileMeta.name,
          status: 'failed',
          message: `File exceeds the ${env.MAX_UPLOAD_FILE_SIZE_MB} MB ingestion limit.`,
        });
        continue;
      }

      const downloadPath = exportSpec
        ? `/files/${encodeURIComponent(fileId)}/export?mimeType=${encodeURIComponent(exportSpec.exportMime)}`
        : `/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;

      const downloadRes = await driveFetch(downloadPath, token);
      if (!downloadRes.ok) {
        results.push({
          driveFileId: fileId,
          fileName: fileMeta.name,
          status: 'failed',
          message: `Failed to download Drive content (${downloadRes.status})`,
        });
        continue;
      }

      const arrayBuffer = await downloadRes.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      if (buffer.length > maxBytes) {
        results.push({
          driveFileId: fileId,
          fileName: fileMeta.name,
          status: 'failed',
          message: `Downloaded content exceeds ${env.MAX_UPLOAD_FILE_SIZE_MB} MB limit.`,
        });
        continue;
      }

      const finalFileName = exportSpec
        ? fileMeta.name.endsWith(exportSpec.extension)
          ? fileMeta.name
          : `${fileMeta.name}${exportSpec.extension}`
        : fileMeta.name;
      const finalMimeType = exportSpec ? exportSpec.targetMime : fileMeta.mimeType;

      // Check if previously imported into this KB so re-sync updates version cleanly
      const [existingSynced] = await db
        .select({ id: documents.id })
        .from(documents)
        .where(
          and(
            eq(documents.organizationId, auth.organization.id),
            eq(documents.knowledgeBaseId, input.knowledgeBaseId),
            sql`${documents.metadataJson}->>'googleDriveFileId' = ${fileId}`,
          ),
        )
        .limit(1);

      const mergedTags = Array.from(new Set([...(input.tags ?? []), 'google-drive']));

      const ingested = await uploadAndIngestDocument(
        auth,
        {
          knowledgeBaseId: input.knowledgeBaseId,
          fileBuffer: buffer,
          fileName: finalFileName,
          mimeType: finalMimeType,
          title: fileMeta.name,
          category: input.category?.trim() || 'Google Drive',
          tags: mergedTags,
          allowedRoles: input.allowedRoles,
          chunkingStrategy: input.chunkingStrategy,
          replaceDocumentId: existingSynced?.id,
          changeNotes: existingSynced
            ? 'Re-synced latest revision from Google Drive'
            : 'Imported from Google Drive',
          extraMetadata: {
            source: 'google_drive',
            googleDriveFileId: fileMeta.id,
            googleDriveMimeType: fileMeta.mimeType,
            googleDriveModifiedTime: fileMeta.modifiedTime ?? null,
            googleDriveWebViewLink: fileMeta.webViewLink ?? null,
            lastSyncedAt: new Date().toISOString(),
          },
        },
        meta,
      );

      results.push({
        driveFileId: fileId,
        fileName: fileMeta.name,
        status: ingested.duplicate ? 'duplicate' : existingSynced ? 'updated' : 'indexed',
        documentId: ingested.document.id,
        chunkCount: ingested.chunkCount ?? ingested.document.chunkCount,
        message: ingested.message,
      });
    } catch (error) {
      results.push({
        driveFileId: fileId,
        fileName: fileId,
        status: 'failed',
        message: error instanceof Error ? error.message : 'Unexpected Drive import error',
      });
    }
  }

  await recordAuditLog({
    organizationId: auth.organization.id,
    userId: auth.user.id,
    action: 'integration.google_drive_imported',
    resourceType: 'document',
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    details: {
      knowledgeBaseId: input.knowledgeBaseId,
      requestedCount: input.fileIds.length,
      indexedCount: results.filter((r) => r.status === 'indexed' || r.status === 'updated').length,
      failedCount: results.filter((r) => r.status === 'failed').length,
    },
  });

  return {
    imported: results.filter((r) => r.status === 'indexed' || r.status === 'updated').length,
    results,
  };
}
