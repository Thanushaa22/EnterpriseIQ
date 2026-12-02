import { Router } from 'express';
import { NotFoundError } from '../middleware/errorHandler.ts';
import { adminRouter, analyticsRouter } from './analytics.routes.ts';
import { authRouter } from './auth.routes.ts';
import { chatRouter, conversationsRouter } from './chat.routes.ts';
import { documentsRouter } from './documents.routes.ts';
import { evaluationRouter } from './evaluation.routes.ts';
import { healthRouter } from './health.routes.ts';
import { integrationsRouter } from './integrations.routes.ts';
import { knowledgeBasesRouter } from './knowledgeBases.routes.ts';

export const apiRouter = Router();

apiRouter.use('/', healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/knowledge-bases', knowledgeBasesRouter);
apiRouter.use('/documents', documentsRouter);
apiRouter.use('/chat', chatRouter);
apiRouter.use('/conversations', conversationsRouter);
apiRouter.use('/analytics', analyticsRouter);
apiRouter.use('/admin', adminRouter);
apiRouter.use('/evaluation', evaluationRouter);
apiRouter.use('/integrations', integrationsRouter);

// Catch-all for unmatched /api/* endpoints so they always return JSON rather than HTML
apiRouter.use((req, _res, next) => {
  next(new NotFoundError(`API endpoint ${req.method} ${req.originalUrl} does not exist`));
});
