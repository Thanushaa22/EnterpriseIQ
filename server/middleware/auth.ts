import type { NextFunction, Request, Response } from 'express';
import { adminAuth } from '../../src/lib/firebase-admin.ts';
import {
  loadAuthenticatedContextByUserId,
  syncFirebaseUser,
  type AuthenticatedContext,
} from '../services/auth.service.ts';
import { verifyAccessToken } from '../services/jwt.service.ts';
import { hasPermission, type CanonicalRoleName } from '../services/rbac.service.ts';
import { ForbiddenError, UnauthorizedError } from './errorHandler.ts';

export interface AuthenticatedRequest extends Request {
  auth?: AuthenticatedContext & {
    authMethod: 'jwt' | 'firebase';
  };
}

export async function requireAuth(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next(new UnauthorizedError('Missing or malformed Authorization header'));
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    next(new UnauthorizedError('Missing bearer token'));
    return;
  }

  // 1. Try EnterpriseIQ HS256 JWT access token first
  const jwtPayload = verifyAccessToken(token);
  if (jwtPayload) {
    try {
      const context = await loadAuthenticatedContextByUserId(jwtPayload.sub);
      if (!context || context.organization.id !== jwtPayload.orgId) {
        next(new UnauthorizedError('Session is no longer valid'));
        return;
      }

      req.auth = { ...context, authMethod: 'jwt' };
      next();
      return;
    } catch (error) {
      next(error);
      return;
    }
  }

  // 2. Fall back to Firebase ID token verification (Google SSO)
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email) {
      next(new UnauthorizedError('Verified identity token does not include an email address'));
      return;
    }

    const context = await syncFirebaseUser(
      {
        firebaseUid: decoded.uid,
        email: decoded.email,
        fullName: decoded.name,
        avatarUrl: decoded.picture,
      },
      {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
      },
    );

    req.auth = { ...context, authMethod: 'firebase' };
    next();
  } catch (error) {
    console.error('[AuthMiddleware] Token verification failed:', error);
    next(new UnauthorizedError('Invalid or expired authentication token'));
  }
}

export function requirePermission(resource: string, action: string) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new UnauthorizedError());
      return;
    }

    if (!hasPermission(req.auth.permissions, resource, action)) {
      next(
        new ForbiddenError(
          `Your role (${req.auth.role.displayName}) does not have permission to ${action} ${resource}`,
        ),
      );
      return;
    }

    next();
  };
}

export function requireRoles(...allowedRoles: CanonicalRoleName[]) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new UnauthorizedError());
      return;
    }

    if (!allowedRoles.includes(req.auth.role.name)) {
      next(new ForbiddenError('Insufficient role privileges for this operation'));
      return;
    }

    next();
  };
}

export function assertOrganizationAccess(
  req: AuthenticatedRequest,
  targetOrganizationId: string,
): void {
  if (!req.auth) {
    throw new UnauthorizedError();
  }
  if (
    req.auth.role.name !== 'super_admin' &&
    req.auth.organization.id !== targetOrganizationId
  ) {
    throw new ForbiddenError('Cross-organization resource access is prohibited');
  }
}
