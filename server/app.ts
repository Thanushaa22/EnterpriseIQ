import express, { type Express } from 'express';
import { env } from './config/env.ts';
import { corsProtection } from './middleware/cors.ts';
import { errorHandler } from './middleware/errorHandler.ts';
import { createRateLimiter } from './middleware/rateLimiter.ts';
import { requestContext } from './middleware/requestContext.ts';
import { sanitizeRequestInput } from './middleware/sanitize.ts';
import { securityHeaders } from './middleware/securityHeaders.ts';
import { apiRouter } from './routes/index.ts';

export function createApiApp(): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(requestContext);
  app.use(securityHeaders);
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));
  app.use(sanitizeRequestInput);

  const apiRateLimiter = createRateLimiter({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    maxRequests: env.RATE_LIMIT_MAX_REQUESTS,
  });

  app.use('/api', corsProtection, apiRateLimiter, apiRouter);
  app.use(errorHandler);

  return app;
}
