import { Router } from 'express';
import { adminAuth } from '../../src/lib/firebase-admin.ts';
import {
  requireAuth,
  requireRoles,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import { UnauthorizedError } from '../middleware/errorHandler.ts';
import { createRateLimiter } from '../middleware/rateLimiter.ts';
import {
  changePasswordSchema,
  createInvitationSchema,
  firebaseSyncSchema,
  forgotPasswordSchema,
  loginSchema,
  refreshSchema,
  registerSchema,
  resetPasswordSchema,
  updateMemberRoleSchema,
  updateProfileSchema,
} from '../schemas/auth.schema.ts';
import {
  changeUserPassword,
  completePasswordReset,
  listOrganizationMembers,
  loginWithPassword,
  logoutUser,
  refreshSession,
  registerUser,
  requestPasswordReset,
  syncFirebaseUser,
  updateMemberRole,
  updateUserProfile,
} from '../services/auth.service.ts';
import {
  createTeamInvitation,
  listTeamInvitations,
  previewTeamInvitation,
  revokeTeamInvitation,
} from '../services/invitation.service.ts';
import { listRolesWithPermissions } from '../services/rbac.service.ts';

export const authRouter = Router();

const authSensitiveRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 25,
});

authRouter.post('/register', authSensitiveRateLimiter, async (req, res, next) => {
  try {
    const parsed = registerSchema.parse(req.body);
    const result = await registerUser(parsed, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
    });
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
});

authRouter.post('/login', authSensitiveRateLimiter, async (req, res, next) => {
  try {
    const parsed = loginSchema.parse(req.body);
    const result = await loginWithPassword(parsed, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
});

authRouter.post('/firebase', async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedError('Missing Firebase ID token');
    }

    const idToken = authHeader.slice('Bearer '.length).trim();
    const decoded = await adminAuth.verifyIdToken(idToken);
    if (!decoded.email) {
      throw new UnauthorizedError('Google account did not return an email address');
    }

    const body = firebaseSyncSchema.parse(req.body ?? {});
    const context = await syncFirebaseUser(
      {
        firebaseUid: decoded.uid,
        email: decoded.email,
        fullName: decoded.name,
        avatarUrl: decoded.picture,
        organizationName: body.organizationName,
        organizationSlug: body.organizationSlug,
        inviteToken: body.inviteToken,
      },
      {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
      },
    );

    res.status(200).json(context);
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      next(error);
      return;
    }
    if (error && typeof error === 'object' && 'code' in error && String(error.code).startsWith('auth/')) {
      next(new UnauthorizedError('Invalid or expired Google sign-in token'));
      return;
    }
    next(error);
  }
});

authRouter.post('/refresh', async (req, res, next) => {
  try {
    const parsed = refreshSchema.parse(req.body);
    const result = await refreshSession(parsed.refreshToken, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
});

authRouter.post('/forgot-password', authSensitiveRateLimiter, async (req, res, next) => {
  try {
    const parsed = forgotPasswordSchema.parse(req.body);
    const result = await requestPasswordReset(parsed.email, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
});

authRouter.post('/reset-password', authSensitiveRateLimiter, async (req, res, next) => {
  try {
    const parsed = resetPasswordSchema.parse(req.body);
    const result = await completePasswordReset(parsed, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
});

authRouter.post('/logout', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!req.auth) throw new UnauthorizedError();
    await logoutUser(req.auth.user.id, req.auth.organization.id, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
    });
    res.status(200).json({ message: 'Signed out successfully' });
  } catch (error) {
    next(error);
  }
});

authRouter.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.status(200).json(req.auth);
});

authRouter.put('/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const parsed = updateProfileSchema.parse(req.body);
    const updated = await updateUserProfile(
      req.auth.user.id,
      req.auth.organization.id,
      parsed,
      {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
      },
    );
    res.status(200).json({ ...updated, authMethod: req.auth.authMethod });
  } catch (error) {
    next(error);
  }
});

authRouter.post('/change-password', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const parsed = changePasswordSchema.parse(req.body);
    const result = await changeUserPassword(
      req.auth.user.id,
      req.auth.organization.id,
      parsed,
      {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
      },
    );
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
});

authRouter.get('/roles', requireAuth, async (_req, res, next) => {
  try {
    const data = await listRolesWithPermissions();
    res.status(200).json({ roles: data });
  } catch (error) {
    next(error);
  }
});

authRouter.get(
  '/organization/members',
  requireAuth,
  requireRoles('super_admin', 'org_admin', 'manager'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const members = await listOrganizationMembers(req.auth.organization.id);
      res.status(200).json({ members });
    } catch (error) {
      next(error);
    }
  },
);

authRouter.patch(
  '/organization/members/:userId/role',
  requireAuth,
  requireRoles('super_admin', 'org_admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const parsed = updateMemberRoleSchema.parse(req.body);
      const targetUserId = String(req.params.userId);
      const updated = await updateMemberRole(req.auth, targetUserId, parsed.roleName, {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
      });
      res.status(200).json({ member: updated });
    } catch (error) {
      next(error);
    }
  },
);

authRouter.get('/invitations/preview', authSensitiveRateLimiter, async (req, res, next) => {
  try {
    const token = String(req.query.token ?? '').trim();
    if (!token || token.length < 16) {
      throw new UnauthorizedError('A valid invitation token is required');
    }
    const invitation = await previewTeamInvitation(token);
    res.status(200).json({ invitation });
  } catch (error) {
    next(error);
  }
});

authRouter.get(
  '/invitations',
  requireAuth,
  requireRoles('super_admin', 'org_admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const invitations = await listTeamInvitations(req.auth.organization.id);
      res.status(200).json({ invitations });
    } catch (error) {
      next(error);
    }
  },
);

authRouter.post(
  '/invitations',
  requireAuth,
  requireRoles('super_admin', 'org_admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const parsed = createInvitationSchema.parse(req.body);
      const forwardedProto = req.header('x-forwarded-proto') || req.protocol || 'https';
      const forwardedHost = req.header('x-forwarded-host') || req.get('host') || '';
      const origin =
        process.env.APP_URL?.trim() ||
        (forwardedHost ? `${forwardedProto}://${forwardedHost}` : 'http://localhost:3000');
      const result = await createTeamInvitation(req.auth, parsed, origin, {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
      });
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

authRouter.delete(
  '/invitations/:invitationId',
  requireAuth,
  requireRoles('super_admin', 'org_admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const result = await revokeTeamInvitation(req.auth, String(req.params.invitationId), {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);
