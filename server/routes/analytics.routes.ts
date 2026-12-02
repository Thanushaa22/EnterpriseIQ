import { Router } from 'express';
import { z } from 'zod';
import {
  requireAuth,
  requireRoles,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import { UnauthorizedError } from '../middleware/errorHandler.ts';
import {
  getAnalyticsOverview,
  getOrganizationAiConfig,
  getPerformanceAnalytics,
  getUsageTrends,
  listAuditLogs,
  updateOrganizationAiConfig,
} from '../services/analytics.service.ts';

export const analyticsRouter = Router();
export const adminRouter = Router();

const filterSchema = z.object({
  days: z.coerce.number().int().min(1).max(365).optional(),
  knowledgeBaseId: z.string().uuid().optional(),
});

const aiConfigSchema = z.object({
  defaultTopK: z.coerce.number().int().min(1).max(20).optional(),
  defaultChunkingStrategy: z
    .enum(['fixed_size', 'recursive_character', 'semantic', 'structure_aware'])
    .optional(),
  defaultSearchMode: z.enum(['hybrid', 'vector', 'bm25']).optional(),
  enableReranking: z.boolean().optional(),
  enableMultiQuery: z.boolean().optional(),
  enableContextCompression: z.boolean().optional(),
});

analyticsRouter.get('/overview', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const filter = filterSchema.parse({
      days: req.query.days,
      knowledgeBaseId: req.query.knowledgeBaseId || undefined,
    });
    const overview = await getAnalyticsOverview(req.auth, filter);
    res.status(200).json(overview);
  } catch (error) {
    next(error);
  }
});

analyticsRouter.get('/usage', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const filter = filterSchema.parse({
      days: req.query.days,
      knowledgeBaseId: req.query.knowledgeBaseId || undefined,
    });
    const usage = await getUsageTrends(req.auth, filter);
    res.status(200).json(usage);
  } catch (error) {
    next(error);
  }
});

analyticsRouter.get('/performance', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const filter = filterSchema.parse({
      days: req.query.days,
      knowledgeBaseId: req.query.knowledgeBaseId || undefined,
    });
    const perf = await getPerformanceAnalytics(req.auth, filter);
    res.status(200).json(perf);
  } catch (error) {
    next(error);
  }
});

adminRouter.get(
  '/audit-logs',
  requireAuth,
  requireRoles('super_admin', 'org_admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const limit = req.query.limit ? Number(req.query.limit) : 50;
      const logs = await listAuditLogs(req.auth, Number.isFinite(limit) ? limit : 50);
      res.status(200).json({ auditLogs: logs });
    } catch (error) {
      next(error);
    }
  },
);

adminRouter.get(
  '/ai-config',
  requireAuth,
  requireRoles('super_admin', 'org_admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const config = await getOrganizationAiConfig(req.auth);
      res.status(200).json({ aiConfig: config });
    } catch (error) {
      next(error);
    }
  },
);

adminRouter.put(
  '/ai-config',
  requireAuth,
  requireRoles('super_admin', 'org_admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const parsed = aiConfigSchema.parse(req.body);
      const updated = await updateOrganizationAiConfig(req.auth, parsed, {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
      });
      res.status(200).json({ aiConfig: updated });
    } catch (error) {
      next(error);
    }
  },
);
