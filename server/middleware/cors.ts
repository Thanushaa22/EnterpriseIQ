import type { NextFunction, Request, Response } from 'express';
import { ForbiddenError } from './errorHandler.ts';

const ALLOWED_METHODS = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
const ALLOWED_HEADERS =
  'Authorization, Content-Type, X-Google-Access-Token, X-Requested-With, Accept';
const EXPOSED_HEADERS = 'X-Request-Id, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset';

function normalizeOrigin(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

function buildAllowedOrigins(req: Request): Set<string> {
  const allowed = new Set<string>();

  // 1. Same-origin host (supports Cloud Run / reverse-proxy X-Forwarded-Host)
  const forwardedHost = req.header('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || req.get('host')?.trim();
  const forwardedProto = req.header('x-forwarded-proto')?.split(',')[0]?.trim();
  const proto = forwardedProto || req.protocol || 'https';
  if (host) {
    const sameOrigin = normalizeOrigin(`${proto}://${host}`);
    if (sameOrigin) allowed.add(sameOrigin);
    if (proto === 'http') {
      const httpsVariant = normalizeOrigin(`https://${host}`);
      if (httpsVariant) allowed.add(httpsVariant);
    }
  }

  // 2. Configured APP_URL
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && appUrl !== 'MY_APP_URL') {
    const normalized = normalizeOrigin(appUrl);
    if (normalized) allowed.add(normalized);
  }

  // 3. Explicit comma-separated CORS_ALLOWED_ORIGINS allowlist
  const extraOrigins = process.env.CORS_ALLOWED_ORIGINS?.trim();
  if (extraOrigins) {
    for (const candidate of extraOrigins.split(',')) {
      const normalized = normalizeOrigin(candidate);
      if (normalized) allowed.add(normalized);
    }
  }

  // 4. Local development origins only outside production
  if (process.env.NODE_ENV !== 'production') {
    allowed.add('http://localhost:3000');
    allowed.add('http://127.0.0.1:3000');
  }

  return allowed;
}

/**
 * Strict allowlist-based CORS middleware.
 * Never emits wildcard `*` on authenticated API endpoints and rejects
 * unauthorized cross-origin browser requests with 403.
 */
export function corsProtection(req: Request, res: Response, next: NextFunction): void {
  const rawOrigin = req.header('origin');
  res.setHeader('Vary', 'Origin');

  if (!rawOrigin) {
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
    return;
  }

  const normalizedOrigin = normalizeOrigin(rawOrigin);
  const allowedOrigins = buildAllowedOrigins(req);

  if (!normalizedOrigin || !allowedOrigins.has(normalizedOrigin)) {
    next(new ForbiddenError('Cross-origin request denied by CORS policy'));
    return;
  }

  res.setHeader('Access-Control-Allow-Origin', normalizedOrigin);
  res.setHeader('Access-Control-Allow-Methods', ALLOWED_METHODS);
  res.setHeader('Access-Control-Allow-Headers', ALLOWED_HEADERS);
  res.setHeader('Access-Control-Expose-Headers', EXPOSED_HEADERS);
  res.setHeader('Access-Control-Max-Age', '600');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  next();
}
