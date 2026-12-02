import { Router } from 'express';
import { z } from 'zod';
import {
  requireAuth,
  requirePermission,
  requireRoles,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import { UnauthorizedError } from '../middleware/errorHandler.ts';
import {
  createKnowledgeBase,
  deleteKnowledgeBase,
  getKnowledgeBaseById,
  listKnowledgeBases,
  updateKnowledgeBase,
} from '../services/knowledgeBase.service.ts';
import { seedSampleKnowledgeBases } from '../services/sampleSeed.service.ts';

export const knowledgeBasesRouter = Router();

const chunkingEnum = z.enum([
  'fixed_size',
  'recursive_character',
  'semantic',
  'structure_aware',
]);

const roleEnum = z.enum(['super_admin', 'org_admin', 'manager', 'employee']);

const createKbSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  description: z.string().trim().max(600).optional(),
  department: z.string().trim().min(1).max(80).optional(),
  visibility: z.enum(['organization', 'restricted', 'private']).optional(),
  allowedRoles: z.array(roleEnum).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(15).optional(),
  chunkingStrategy: chunkingEnum.optional(),
});

const updateKbSchema = createKbSchema.partial();

knowledgeBasesRouter.get('/', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const items = await listKnowledgeBases(req.auth);
    res.status(200).json({ knowledgeBases: items });
  } catch (error) {
    next(error);
  }
});

knowledgeBasesRouter.post(
  '/',
  requireAuth,
  requirePermission('knowledge_bases', 'create'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const parsed = createKbSchema.parse(req.body);
      const created = await createKnowledgeBase(req.auth, parsed, {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
      });
      res.status(201).json({ knowledgeBase: created });
    } catch (error) {
      next(error);
    }
  },
);

knowledgeBasesRouter.post(
  '/seed-samples',
  requireAuth,
  requirePermission('knowledge_bases', 'create'),
  requirePermission('documents', 'create'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const result = await seedSampleKnowledgeBases(req.auth, {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
      });
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

knowledgeBasesRouter.get('/:id', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const kb = await getKnowledgeBaseById(req.auth, String(req.params.id));
    res.status(200).json({ knowledgeBase: kb });
  } catch (error) {
    next(error);
  }
});

knowledgeBasesRouter.put(
  '/:id',
  requireAuth,
  requirePermission('knowledge_bases', 'update'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const parsed = updateKbSchema.parse(req.body);
      const updated = await updateKnowledgeBase(req.auth, String(req.params.id), parsed, {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
      });
      res.status(200).json({ knowledgeBase: updated });
    } catch (error) {
      next(error);
    }
  },
);

knowledgeBasesRouter.delete(
  '/:id',
  requireAuth,
  requireRoles('super_admin', 'org_admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const result = await deleteKnowledgeBase(req.auth, String(req.params.id), {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);
