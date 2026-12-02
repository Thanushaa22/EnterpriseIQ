import crypto from 'node:crypto';
import { and, asc, eq, gt } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import { organizations, permissions, roles, users } from '../../src/db/schema.ts';
import {
  AppError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../middleware/errorHandler.ts';
import { recordAuditLog } from './audit.service.ts';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from './jwt.service.ts';
import {
  generateSecureToken,
  hashOpaqueToken,
  hashPassword,
  timingSafeHexEquals,
  verifyPassword,
} from './password.service.ts';
import {
  markInvitationAccepted,
  resolveAndValidateInvitationForEmail,
} from './invitation.service.ts';
import {
  ensureDefaultRolesSeeded,
  getRoleByName,
  type CanonicalRoleName,
} from './rbac.service.ts';

const WORKSPACE_OWNER_EMAIL = 'thanushamanjunath2233@gmail.com';

export interface AuthenticatedContext {
  user: {
    id: string;
    uid: string;
    email: string;
    fullName: string;
    department: string;
    jobTitle: string;
    avatarUrl: string | null;
    authProvider: string;
    isActive: boolean;
    hasPassword: boolean;
    lastLoginAt: string | null;
    createdAt: string;
  };
  organization: {
    id: string;
    name: string;
    slug: string;
    domain: string | null;
  };
  role: {
    id: string;
    name: CanonicalRoleName;
    displayName: string;
    hierarchyLevel: number;
  };
  permissions: string[];
}

export interface RequestMeta {
  ipAddress?: string | null;
  userAgent?: string | null;
}

function slugifyOrgName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return base || 'workspace';
}

async function createUniqueOrganization(name: string, domain: string | null) {
  const baseSlug = slugifyOrgName(name);
  let candidate = baseSlug;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const existing = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.slug, candidate))
      .limit(1);

    if (existing.length === 0) {
      const [created] = await db
        .insert(organizations)
        .values({
          name,
          slug: candidate,
          domain,
        })
        .returning();
      return created;
    }

    candidate = `${baseSlug}-${crypto.randomBytes(2).toString('hex')}`;
  }

  throw new AppError('Unable to allocate unique organization code', 500, 'ORG_CREATE_FAILED');
}

export async function loadAuthenticatedContextByUserId(
  userId: string,
): Promise<AuthenticatedContext | null> {
  try {
    const rows = await db
      .select({
        user: users,
        organization: organizations,
        role: roles,
      })
      .from(users)
      .innerJoin(organizations, eq(users.organizationId, organizations.id))
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(eq(users.id, userId))
      .limit(1);

    const row = rows[0];
    if (!row || !row.user.isActive) return null;

    const permRows = await db
      .select({ resource: permissions.resource, action: permissions.action })
      .from(permissions)
      .where(eq(permissions.roleId, row.role.id));

    return {
      user: {
        id: row.user.id,
        uid: row.user.uid,
        email: row.user.email,
        fullName: row.user.fullName,
        department: row.user.department,
        jobTitle: row.user.jobTitle,
        avatarUrl: row.user.avatarUrl,
        authProvider: row.user.authProvider,
        isActive: row.user.isActive,
        hasPassword: Boolean(row.user.passwordHash),
        lastLoginAt: row.user.lastLoginAt ? row.user.lastLoginAt.toISOString() : null,
        createdAt: row.user.createdAt.toISOString(),
      },
      organization: {
        id: row.organization.id,
        name: row.organization.name,
        slug: row.organization.slug,
        domain: row.organization.domain,
      },
      role: {
        id: row.role.id,
        name: row.role.name as CanonicalRoleName,
        displayName: row.role.displayName,
        hierarchyLevel: row.role.hierarchyLevel,
      },
      permissions: permRows.map((p) => `${p.resource}:${p.action}`),
    };
  } catch (error) {
    console.error('[Auth] Failed to load user context:', error);
    throw new AppError('Unable to load user profile', 500, 'DB_QUERY_FAILED');
  }
}

async function issueJwtSession(context: AuthenticatedContext) {
  const accessToken = signAccessToken({
    userId: context.user.id,
    uid: context.user.uid,
    organizationId: context.organization.id,
    roleName: context.role.name,
    email: context.user.email,
  });

  const refreshToken = signRefreshToken({
    userId: context.user.id,
    organizationId: context.organization.id,
  });

  const refreshExpiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000);

  try {
    await db
      .update(users)
      .set({
        refreshTokenHash: hashOpaqueToken(refreshToken),
        refreshTokenExpiresAt: refreshExpiresAt,
        lastLoginAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(users.id, context.user.id));
  } catch (error) {
    console.error('[Auth] Failed to persist refresh token:', error);
    throw new AppError('Unable to establish session', 500, 'SESSION_ERROR');
  }

  return {
    accessToken,
    refreshToken,
    tokenType: 'Bearer' as const,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
  };
}

export async function registerUser(
  input: {
    email: string;
    password: string;
    fullName: string;
    organizationName?: string;
    organizationSlug?: string;
    department?: string;
    jobTitle?: string;
    inviteToken?: string;
  },
  meta: RequestMeta = {},
) {
  await ensureDefaultRolesSeeded();
  const normalizedEmail = input.email.trim().toLowerCase();

  try {
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (existing.length > 0) {
      throw new AppError('An account with this email already exists', 409, 'EMAIL_EXISTS');
    }

    let org: typeof organizations.$inferSelect;
    let assignedRoleName: CanonicalRoleName;
    let acceptedInvitationId: string | null = null;
    let invitedDepartment: string | null = null;
    let invitedJobTitle: string | null = null;

    if (input.inviteToken) {
      const inviteMatch = await resolveAndValidateInvitationForEmail(
        input.inviteToken,
        normalizedEmail,
      );
      org = inviteMatch.organization;
      assignedRoleName =
        normalizedEmail === WORKSPACE_OWNER_EMAIL
          ? 'super_admin'
          : (inviteMatch.invitation.roleName as CanonicalRoleName);
      acceptedInvitationId = inviteMatch.invitation.id;
      invitedDepartment = inviteMatch.invitation.department;
      invitedJobTitle = inviteMatch.invitation.jobTitle;
    } else if (input.organizationSlug) {
      const [foundOrg] = await db
        .select()
        .from(organizations)
        .where(eq(organizations.slug, input.organizationSlug.toLowerCase()))
        .limit(1);

      if (!foundOrg) {
        throw new NotFoundError('No organization matches the provided workspace code');
      }
      org = foundOrg;
      assignedRoleName =
        normalizedEmail === WORKSPACE_OWNER_EMAIL ? 'super_admin' : 'employee';
    } else {
      const emailDomain = normalizedEmail.split('@')[1] ?? null;
      const orgName =
        input.organizationName?.trim() || `${input.fullName.split(' ')[0]}'s Organization`;
      org = await createUniqueOrganization(orgName, emailDomain);
      assignedRoleName =
        normalizedEmail === WORKSPACE_OWNER_EMAIL ? 'super_admin' : 'org_admin';
    }

    const roleRow = await getRoleByName(assignedRoleName);
    if (!roleRow) {
      throw new AppError('Role definitions are not initialized', 500, 'RBAC_ERROR');
    }

    const passwordHash = await hashPassword(input.password);
    const localUid = `local:${crypto.randomUUID()}`;

    const [createdUser] = await db
      .insert(users)
      .values({
        uid: localUid,
        organizationId: org.id,
        roleId: roleRow.id,
        email: normalizedEmail,
        fullName: input.fullName.trim(),
        department: input.department?.trim() || invitedDepartment || 'General',
        jobTitle:
          input.jobTitle?.trim() ||
          invitedJobTitle ||
          (assignedRoleName === 'employee' ? 'Team Member' : 'Workspace Administrator'),
        passwordHash,
        authProvider: 'local',
        isActive: true,
      })
      .returning();

    if (acceptedInvitationId) {
      await markInvitationAccepted(acceptedInvitationId, createdUser.id);
    }

    const context = await loadAuthenticatedContextByUserId(createdUser.id);
    if (!context) {
      throw new AppError('Failed to load newly created user', 500, 'USER_LOAD_FAILED');
    }

    const tokens = await issueJwtSession(context);

    await recordAuditLog({
      organizationId: org.id,
      userId: createdUser.id,
      action: acceptedInvitationId ? 'auth.register_via_invite' : 'auth.register',
      resourceType: 'user',
      resourceId: createdUser.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      details: { role: assignedRoleName, joinedExistingOrg: Boolean(input.organizationSlug) },
    });

    return {
      ...context,
      tokens,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('[Auth] Registration error:', error);
    throw new AppError('Unable to complete registration', 500, 'REGISTRATION_FAILED');
  }
}

export async function loginWithPassword(
  input: { email: string; password: string },
  meta: RequestMeta = {},
) {
  await ensureDefaultRolesSeeded();
  const normalizedEmail = input.email.trim().toLowerCase();

  try {
    const [userRow] = await db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (!userRow || !userRow.isActive || !userRow.passwordHash) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const valid = await verifyPassword(input.password, userRow.passwordHash);
    if (!valid) {
      await recordAuditLog({
        organizationId: userRow.organizationId,
        userId: userRow.id,
        action: 'auth.login_failed',
        resourceType: 'user',
        resourceId: userRow.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        details: { reason: 'invalid_password' },
      });
      throw new UnauthorizedError('Invalid email or password');
    }

    const context = await loadAuthenticatedContextByUserId(userRow.id);
    if (!context) {
      throw new UnauthorizedError('Account is inactive or unavailable');
    }

    const tokens = await issueJwtSession(context);

    await recordAuditLog({
      organizationId: context.organization.id,
      userId: context.user.id,
      action: 'auth.login',
      resourceType: 'user',
      resourceId: context.user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      details: { method: 'password' },
    });

    return {
      ...context,
      tokens,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('[Auth] Login error:', error);
    throw new AppError('Unable to sign in right now', 500, 'LOGIN_FAILED');
  }
}

export async function syncFirebaseUser(
  input: {
    firebaseUid: string;
    email: string;
    fullName?: string | null;
    avatarUrl?: string | null;
    organizationName?: string;
    organizationSlug?: string;
    inviteToken?: string;
  },
  meta: RequestMeta = {},
): Promise<AuthenticatedContext> {
  await ensureDefaultRolesSeeded();
  const normalizedEmail = input.email.trim().toLowerCase();
  const displayName =
    input.fullName?.trim() ||
    normalizedEmail
      .split('@')[0]
      .replace(/[._-]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());

  try {
    // 1. Check existing user by Firebase UID first
    const [byUid] = await db
      .select()
      .from(users)
      .where(eq(users.uid, input.firebaseUid))
      .limit(1);

    if (byUid) {
      if (!byUid.isActive) {
        throw new ForbiddenError('This account has been deactivated by an administrator');
      }

      await db
        .update(users)
        .set({
          email: normalizedEmail,
          avatarUrl: input.avatarUrl ?? byUid.avatarUrl,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(users.id, byUid.id));

      const context = await loadAuthenticatedContextByUserId(byUid.id);
      if (!context) throw new UnauthorizedError('Unable to load user account');
      return context;
    }

    // 2. Check existing user by email (link Google SSO to existing local account)
    const [byEmail] = await db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (byEmail) {
      if (!byEmail.isActive) {
        throw new ForbiddenError('This account has been deactivated by an administrator');
      }

      await db
        .update(users)
        .set({
          uid: input.firebaseUid,
          avatarUrl: input.avatarUrl ?? byEmail.avatarUrl,
          authProvider: byEmail.passwordHash ? 'hybrid' : 'google',
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(users.id, byEmail.id));

      const context = await loadAuthenticatedContextByUserId(byEmail.id);
      if (!context) throw new UnauthorizedError('Unable to load user account');

      await recordAuditLog({
        organizationId: context.organization.id,
        userId: context.user.id,
        action: 'auth.google_linked',
        resourceType: 'user',
        resourceId: context.user.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return context;
    }

    // 3. Provision a new PostgreSQL user & organization safely with upsert conflict handling
    let org: typeof organizations.$inferSelect;
    let roleName: CanonicalRoleName;
    let acceptedInvitationId: string | null = null;
    let invitedDepartment = 'General';
    let invitedJobTitle: string | null = null;

    if (input.inviteToken) {
      const inviteMatch = await resolveAndValidateInvitationForEmail(
        input.inviteToken,
        normalizedEmail,
      );
      org = inviteMatch.organization;
      roleName =
        normalizedEmail === WORKSPACE_OWNER_EMAIL
          ? 'super_admin'
          : (inviteMatch.invitation.roleName as CanonicalRoleName);
      acceptedInvitationId = inviteMatch.invitation.id;
      invitedDepartment = inviteMatch.invitation.department || 'General';
      invitedJobTitle = inviteMatch.invitation.jobTitle || null;
    } else if (input.organizationSlug) {
      const [foundOrg] = await db
        .select()
        .from(organizations)
        .where(eq(organizations.slug, input.organizationSlug.toLowerCase()))
        .limit(1);

      if (!foundOrg) {
        throw new NotFoundError('No organization matches the provided workspace code');
      }
      org = foundOrg;
      roleName = normalizedEmail === WORKSPACE_OWNER_EMAIL ? 'super_admin' : 'employee';
    } else {
      const emailDomain = normalizedEmail.split('@')[1] ?? null;
      const orgName =
        input.organizationName?.trim() || `${displayName.split(' ')[0]}'s EnterpriseIQ`;
      org = await createUniqueOrganization(orgName, emailDomain);
      roleName = normalizedEmail === WORKSPACE_OWNER_EMAIL ? 'super_admin' : 'org_admin';
    }

    const roleRow = await getRoleByName(roleName);
    if (!roleRow) {
      throw new AppError('Role definitions are not initialized', 500, 'RBAC_ERROR');
    }

    const [upserted] = await db
      .insert(users)
      .values({
        uid: input.firebaseUid,
        organizationId: org.id,
        roleId: roleRow.id,
        email: normalizedEmail,
        fullName: displayName,
        avatarUrl: input.avatarUrl ?? null,
        department: invitedDepartment,
        jobTitle:
          invitedJobTitle || (roleName === 'employee' ? 'Team Member' : 'Workspace Administrator'),
        authProvider: 'google',
        isActive: true,
        lastLoginAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: normalizedEmail,
          avatarUrl: input.avatarUrl ?? null,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        },
      })
      .returning();

    if (acceptedInvitationId) {
      await markInvitationAccepted(acceptedInvitationId, upserted.id);
    }

    const context = await loadAuthenticatedContextByUserId(upserted.id);
    if (!context) {
      throw new AppError('Unable to load synchronized user account', 500, 'USER_LOAD_FAILED');
    }

    await recordAuditLog({
      organizationId: context.organization.id,
      userId: context.user.id,
      action: 'auth.google_sso',
      resourceType: 'user',
      resourceId: context.user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      details: { role: roleName },
    });

    return context;
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('[Auth] Firebase sync failed:', error);
    throw new AppError('Unable to synchronize Google account', 500, 'FIREBASE_SYNC_FAILED');
  }
}

export async function refreshSession(refreshToken: string, meta: RequestMeta = {}) {
  const payload = verifyRefreshToken(refreshToken);
  if (!payload) {
    throw new UnauthorizedError('Invalid or expired refresh token');
  }

  try {
    const [userRow] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, payload.sub), eq(users.organizationId, payload.orgId)))
      .limit(1);

    if (
      !userRow ||
      !userRow.isActive ||
      !userRow.refreshTokenHash ||
      !userRow.refreshTokenExpiresAt ||
      userRow.refreshTokenExpiresAt.getTime() <= Date.now()
    ) {
      throw new UnauthorizedError('Refresh session is no longer valid');
    }

    const incomingHash = hashOpaqueToken(refreshToken);
    if (!timingSafeHexEquals(incomingHash, userRow.refreshTokenHash)) {
      // Possible token reuse: revoke active session immediately
      await db
        .update(users)
        .set({ refreshTokenHash: null, refreshTokenExpiresAt: null, updatedAt: new Date() })
        .where(eq(users.id, userRow.id));
      throw new UnauthorizedError('Refresh token has been revoked');
    }

    const context = await loadAuthenticatedContextByUserId(userRow.id);
    if (!context) {
      throw new UnauthorizedError('User account is inactive');
    }

    const tokens = await issueJwtSession(context);

    await recordAuditLog({
      organizationId: context.organization.id,
      userId: context.user.id,
      action: 'auth.refresh',
      resourceType: 'user',
      resourceId: context.user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      ...context,
      tokens,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('[Auth] Refresh session failed:', error);
    throw new AppError('Unable to refresh session', 500, 'REFRESH_FAILED');
  }
}

export async function logoutUser(
  userId: string,
  organizationId: string,
  meta: RequestMeta = {},
): Promise<void> {
  try {
    await db
      .update(users)
      .set({
        refreshTokenHash: null,
        refreshTokenExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(and(eq(users.id, userId), eq(users.organizationId, organizationId)));

    await recordAuditLog({
      organizationId,
      userId,
      action: 'auth.logout',
      resourceType: 'user',
      resourceId: userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  } catch (error) {
    console.error('[Auth] Logout update failed:', error);
    throw new AppError('Unable to terminate session cleanly', 500, 'LOGOUT_FAILED');
  }
}

export async function requestPasswordReset(
  email: string,
  meta: RequestMeta = {},
): Promise<{ message: string }> {
  const normalizedEmail = email.trim().toLowerCase();
  const safeResponse = {
    message:
      'If an active account matches that email address, password reset instructions have been issued.',
  };

  try {
    const [userRow] = await db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (!userRow || !userRow.isActive) {
      return safeResponse;
    }

    const resetToken = generateSecureToken(32);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes

    await db
      .update(users)
      .set({
        resetTokenHash: hashOpaqueToken(resetToken),
        resetTokenExpiresAt: expiresAt,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userRow.id));

    await recordAuditLog({
      organizationId: userRow.organizationId,
      userId: userRow.id,
      action: 'auth.password_reset_requested',
      resourceType: 'user',
      resourceId: userRow.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      details: { expiresAt: expiresAt.toISOString() },
    });

    return safeResponse;
  } catch (error) {
    console.error('[Auth] Password reset request failed:', error);
    return safeResponse;
  }
}

export async function completePasswordReset(
  input: { token: string; newPassword: string },
  meta: RequestMeta = {},
): Promise<{ message: string }> {
  const tokenHash = hashOpaqueToken(input.token);

  try {
    const [userRow] = await db
      .select()
      .from(users)
      .where(and(eq(users.resetTokenHash, tokenHash), gt(users.resetTokenExpiresAt, new Date())))
      .limit(1);

    if (!userRow || !userRow.isActive) {
      throw new ValidationError('Reset token is invalid or has expired');
    }

    const nextHash = await hashPassword(input.newPassword);

    await db
      .update(users)
      .set({
        passwordHash: nextHash,
        authProvider: userRow.authProvider === 'google' ? 'hybrid' : userRow.authProvider,
        resetTokenHash: null,
        resetTokenExpiresAt: null,
        refreshTokenHash: null,
        refreshTokenExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userRow.id));

    await recordAuditLog({
      organizationId: userRow.organizationId,
      userId: userRow.id,
      action: 'auth.password_reset_completed',
      resourceType: 'user',
      resourceId: userRow.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { message: 'Password updated successfully. Please sign in with your new password.' };
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('[Auth] Complete password reset failed:', error);
    throw new AppError('Unable to reset password', 500, 'PASSWORD_RESET_FAILED');
  }
}

export async function updateUserProfile(
  userId: string,
  organizationId: string,
  input: { fullName?: string; department?: string; jobTitle?: string },
  meta: RequestMeta = {},
): Promise<AuthenticatedContext> {
  try {
    const updatePayload: Partial<typeof users.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (input.fullName !== undefined) updatePayload.fullName = input.fullName.trim();
    if (input.department !== undefined) updatePayload.department = input.department.trim();
    if (input.jobTitle !== undefined) updatePayload.jobTitle = input.jobTitle.trim();

    await db
      .update(users)
      .set(updatePayload)
      .where(and(eq(users.id, userId), eq(users.organizationId, organizationId)));

    const updated = await loadAuthenticatedContextByUserId(userId);
    if (!updated) throw new NotFoundError('User profile not found');

    await recordAuditLog({
      organizationId,
      userId,
      action: 'user.profile_updated',
      resourceType: 'user',
      resourceId: userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      details: { updatedFields: Object.keys(input) },
    });

    return updated;
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('[Auth] Profile update failed:', error);
    throw new AppError('Unable to update profile', 500, 'PROFILE_UPDATE_FAILED');
  }
}

export async function changeUserPassword(
  userId: string,
  organizationId: string,
  input: { currentPassword?: string; newPassword: string },
  meta: RequestMeta = {},
): Promise<{ message: string }> {
  try {
    const [userRow] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, userId), eq(users.organizationId, organizationId)))
      .limit(1);

    if (!userRow) throw new NotFoundError('User account not found');

    if (userRow.passwordHash) {
      if (!input.currentPassword) {
        throw new ValidationError('Current password is required to change your password');
      }
      const valid = await verifyPassword(input.currentPassword, userRow.passwordHash);
      if (!valid) {
        throw new UnauthorizedError('Current password is incorrect');
      }
    }

    const nextHash = await hashPassword(input.newPassword);
    await db
      .update(users)
      .set({
        passwordHash: nextHash,
        authProvider: userRow.authProvider === 'google' ? 'hybrid' : userRow.authProvider,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userRow.id));

    await recordAuditLog({
      organizationId,
      userId,
      action: 'auth.password_changed',
      resourceType: 'user',
      resourceId: userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { message: 'Password updated successfully.' };
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('[Auth] Change password failed:', error);
    throw new AppError('Unable to update password', 500, 'PASSWORD_CHANGE_FAILED');
  }
}

export async function listOrganizationMembers(organizationId: string) {
  try {
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        department: users.department,
        jobTitle: users.jobTitle,
        authProvider: users.authProvider,
        isActive: users.isActive,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
        roleName: roles.name,
        roleDisplayName: roles.displayName,
        hierarchyLevel: roles.hierarchyLevel,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(eq(users.organizationId, organizationId))
      .orderBy(asc(users.createdAt));

    return rows.map((row) => ({
      id: row.id,
      email: row.email,
      fullName: row.fullName,
      department: row.department,
      jobTitle: row.jobTitle,
      authProvider: row.authProvider,
      isActive: row.isActive,
      lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      role: {
        name: row.roleName as CanonicalRoleName,
        displayName: row.roleDisplayName,
        hierarchyLevel: row.hierarchyLevel,
      },
    }));
  } catch (error) {
    console.error('[Auth] Failed to list organization members:', error);
    throw new AppError('Unable to load organization members', 500, 'MEMBERS_LOAD_FAILED');
  }
}

export async function updateMemberRole(
  actor: AuthenticatedContext,
  targetUserId: string,
  newRoleName: CanonicalRoleName,
  meta: RequestMeta = {},
) {
  if (actor.role.name !== 'super_admin' && actor.role.name !== 'org_admin') {
    throw new ForbiddenError('Only administrators can change member roles');
  }

  if (newRoleName === 'super_admin' && actor.role.name !== 'super_admin') {
    throw new ForbiddenError('Only a Super Admin can grant the Super Admin role');
  }

  try {
    const [targetRow] = await db
      .select({ user: users, role: roles })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(
        and(
          eq(users.id, targetUserId),
          eq(users.organizationId, actor.organization.id),
        ),
      )
      .limit(1);

    if (!targetRow) {
      throw new NotFoundError('Organization member not found');
    }

    if (targetRow.role.name === 'super_admin' && actor.role.name !== 'super_admin') {
      throw new ForbiddenError('Cannot modify a Super Admin account');
    }

    if (
      targetRow.user.id === actor.user.id &&
      newRoleName !== 'super_admin' &&
      newRoleName !== 'org_admin'
    ) {
      throw new ValidationError('Administrators cannot demote themselves below admin level');
    }

    const nextRole = await getRoleByName(newRoleName);
    if (!nextRole) {
      throw new NotFoundError('Requested role does not exist');
    }

    await db
      .update(users)
      .set({
        roleId: nextRole.id,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(users.id, targetUserId),
          eq(users.organizationId, actor.organization.id),
        ),
      );

    await recordAuditLog({
      organizationId: actor.organization.id,
      userId: actor.user.id,
      action: 'rbac.member_role_updated',
      resourceType: 'user',
      resourceId: targetUserId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      details: { previousRole: targetRow.role.name, newRole: newRoleName },
    });

    const updated = await loadAuthenticatedContextByUserId(targetUserId);
    return updated;
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('[Auth] Member role update failed:', error);
    throw new AppError('Unable to update member role', 500, 'ROLE_UPDATE_FAILED');
  }
}
