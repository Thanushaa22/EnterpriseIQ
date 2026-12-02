import { Router } from 'express';
import { z } from 'zod';
import {
  requireAuth,
  requireRoles,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import { UnauthorizedError } from '../middleware/errorHandler.ts';
import {
  generateEvaluationDatasetFromCorpus,
  runRagEvaluationSuite,
} from '../services/evaluation.service.ts';

export const evaluationRouter = Router();

const generateSchema = z.object({
  knowledgeBaseIds: z.array(z.string().uuid()).optional(),
  maxCases: z.coerce.number().int().min(1).max(6).optional(),
});

const runEvalSchema = z.object({
  knowledgeBaseIds: z.array(z.string().uuid()).optional(),
  topK: z.coerce.number().int().min(1).max(10).optional(),
  compareStrategies: z.boolean().optional(),
  testCases: z
    .array(
      z.object({
        question: z.string().trim().min(3).max(500),
        expectedDocumentIds: z.array(z.string().uuid()).min(1),
        expectedKeywords: z.array(z.string().trim().min(1)).optional(),
        groundTruthAnswer: z.string().trim().max(1000).optional(),
      }),
    )
    .min(1)
    .max(10),
});

evaluationRouter.post(
  '/generate-dataset',
  requireAuth,
  requireRoles('super_admin', 'org_admin', 'manager'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const parsed = generateSchema.parse(req.body ?? {});
      const cases = await generateEvaluationDatasetFromCorpus(req.auth, parsed);
      res.status(200).json({ testCases: cases });
    } catch (error) {
      next(error);
    }
  },
);

evaluationRouter.post(
  '/run',
  requireAuth,
  requireRoles('super_admin', 'org_admin', 'manager'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const parsed = runEvalSchema.parse(req.body);
      const report = await runRagEvaluationSuite(req.auth, parsed, {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
      });
      res.status(200).json(report);
    } catch (error) {
      next(error);
    }
  },
);
