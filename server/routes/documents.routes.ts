import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { env } from '../config/env.ts';
import {
  requireAuth,
  requirePermission,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import { UnauthorizedError, ValidationError } from '../middleware/errorHandler.ts';
import type { ChunkingStrategyName } from '../services/chunking.service.ts';
import {
  deleteDocument,
  getDocumentById,
  listDocuments,
  reindexDocument,
  uploadAndIngestDocument,
} from '../services/document.service.ts';
import type { CanonicalRoleName } from '../services/rbac.service.ts';

export const documentsRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_UPLOAD_FILE_SIZE_MB * 1024 * 1024,
    files: 10,
  },
});

const chunkingEnum = z.enum([
  'fixed_size',
  'recursive_character',
  'semantic',
  'structure_aware',
]);

const reindexSchema = z.object({
  chunkingStrategy: chunkingEnum.optional(),
  changeNotes: z.string().trim().max(300).optional(),
});

function parseCsvOrJsonStringArray(raw: unknown): string[] | undefined {
  if (!raw) return undefined;
  if (Array.isArray(raw)) {
    return raw.map((v) => String(v).trim()).filter(Boolean);
  }
  const str = String(raw).trim();
  if (!str) return undefined;
  if (str.startsWith('[')) {
    try {
      const parsed = JSON.parse(str);
      if (Array.isArray(parsed)) {
        return parsed.map((v) => String(v).trim()).filter(Boolean);
      }
    } catch {
      // Fallback to comma split
    }
  }
  return str
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

documentsRouter.post(
  '/upload',
  requireAuth,
  requirePermission('documents', 'create'),
  upload.array('files', 10),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.auth) throw new UnauthorizedError();

      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      if (files.length === 0) {
        throw new ValidationError('Attach at least one document file using field "files".');
      }

      const knowledgeBaseId = String(req.body?.knowledgeBaseId ?? '').trim();
      if (!knowledgeBaseId) {
        throw new ValidationError('knowledgeBaseId is required.');
      }

      const category = req.body?.category ? String(req.body.category).trim() : undefined;
      const tags = parseCsvOrJsonStringArray(req.body?.tags);
      const allowedRoles = parseCsvOrJsonStringArray(req.body?.allowedRoles) as
        | CanonicalRoleName[]
        | undefined;
      const rawStrategy = req.body?.chunkingStrategy ? String(req.body.chunkingStrategy) : undefined;
      const chunkingStrategy = rawStrategy
        ? (chunkingEnum.parse(rawStrategy) as ChunkingStrategyName)
        : undefined;
      const changeNotes = req.body?.changeNotes ? String(req.body.changeNotes) : undefined;
      const replaceDocumentId =
        files.length === 1 && req.body?.replaceDocumentId
          ? String(req.body.replaceDocumentId)
          : undefined;
      const customTitle =
        files.length === 1 && req.body?.title ? String(req.body.title) : undefined;

      const results = [];
      for (const file of files) {
        const ingested = await uploadAndIngestDocument(
          req.auth,
          {
            knowledgeBaseId,
            fileBuffer: file.buffer,
            fileName: file.originalname,
            mimeType: file.mimetype,
            title: customTitle,
            category,
            tags,
            allowedRoles,
            chunkingStrategy,
            changeNotes,
            replaceDocumentId,
          },
          {
            ipAddress: req.ip,
            userAgent: req.header('user-agent'),
          },
        );
        results.push(ingested);
      }

      res.status(201).json({
        uploaded: results.length,
        results,
        document: results[0]?.document,
      });
    } catch (error) {
      next(error);
    }
  },
);

documentsRouter.get('/', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const items = await listDocuments(req.auth, {
      knowledgeBaseId: req.query.knowledgeBaseId ? String(req.query.knowledgeBaseId) : undefined,
      category: req.query.category ? String(req.query.category) : undefined,
      status: req.query.status ? String(req.query.status) : undefined,
      search: req.query.search ? String(req.query.search) : undefined,
    });
    res.status(200).json({ documents: items });
  } catch (error) {
    next(error);
  }
});

documentsRouter.get('/:id', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const doc = await getDocumentById(req.auth, String(req.params.id));
    res.status(200).json({ document: doc });
  } catch (error) {
    next(error);
  }
});

documentsRouter.post(
  '/:id/reindex',
  requireAuth,
  requirePermission('documents', 'update'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const parsed = reindexSchema.parse(req.body ?? {});
      const result = await reindexDocument(req.auth, String(req.params.id), parsed, {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

documentsRouter.delete(
  '/:id',
  requireAuth,
  requirePermission('documents', 'delete'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const result = await deleteDocument(req.auth, String(req.params.id), {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);
