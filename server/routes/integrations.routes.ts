import { Router } from 'express';
import { z } from 'zod';
import {
  requireAuth,
  requirePermission,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import { UnauthorizedError } from '../middleware/errorHandler.ts';
import type { ChunkingStrategyName } from '../services/chunking.service.ts';
import {
  importGoogleDriveFiles,
  listGoogleDriveFiles,
} from '../services/googleDrive.service.ts';
import type { CanonicalRoleName } from '../services/rbac.service.ts';

export const integrationsRouter = Router();

const chunkingEnum = z.enum([
  'fixed_size',
  'recursive_character',
  'semantic',
  'structure_aware',
]);

const roleEnum = z.enum(['super_admin', 'org_admin', 'manager', 'employee']);

const importDriveSchema = z.object({
  fileIds: z
    .array(z.string().trim().regex(/^[a-zA-Z0-9_-]{8,128}$/, 'Invalid Google Drive file ID'))
    .min(1)
    .max(10),
  knowledgeBaseId: z.string().uuid('Valid knowledgeBaseId is required'),
  category: z.string().trim().max(80).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(15).optional(),
  allowedRoles: z.array(roleEnum).optional(),
  chunkingStrategy: chunkingEnum.optional(),
});

integrationsRouter.get(
  '/google-drive/files',
  requireAuth,
  requirePermission('documents', 'create'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const driveToken = req.header('x-google-access-token');
      const query = req.query.q ? String(req.query.q) : undefined;
      const pageSize = req.query.pageSize ? Number(req.query.pageSize) : 25;
      const result = await listGoogleDriveFiles(req.auth, driveToken ?? '', {
        query,
        pageSize: Number.isFinite(pageSize) ? pageSize : 25,
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

integrationsRouter.post(
  '/google-drive/import',
  requireAuth,
  requirePermission('documents', 'create'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const driveToken = req.header('x-google-access-token');
      const parsed = importDriveSchema.parse(req.body);
      const result = await importGoogleDriveFiles(
        req.auth,
        driveToken ?? '',
        {
          fileIds: parsed.fileIds,
          knowledgeBaseId: parsed.knowledgeBaseId,
          category: parsed.category,
          tags: parsed.tags,
          allowedRoles: parsed.allowedRoles as CanonicalRoleName[] | undefined,
          chunkingStrategy: parsed.chunkingStrategy as ChunkingStrategyName | undefined,
        },
        {
          ipAddress: req.ip,
          userAgent: req.header('user-agent'),
        },
      );
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);
