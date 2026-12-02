import { and, desc, eq, gt } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import { organizations, roles, teamInvitations, users } from '../../src/db/schema.ts';
import {
  AppError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../middleware/errorHandler.ts';
import { recordAuditLog } from './audit.service.ts';
import type { AuthenticatedContext, RequestMeta } from './auth.service.ts';
import { generateSecureToken, hashOpaqueToken } from './password.service.ts';
import { ensureDefaultRolesSeeded, type CanonicalRoleName } from './rbac.service.ts';

const INVITE_EXPIRY_DAYS = 7;

export function isSafePublicHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;

    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '::'
    ) {
      return false;
    }

    // Block private/loopback/link-local IPv4 ranges (127.0.0.0/8, 10.0.0.0/8, 172.16-31.x.x, 192.168.x.x, 169.254.x.x)
    const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4Match) {
      const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
      if (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168)
      ) {
        return false;
      }
    }

    // Block IPv6 private/link-local/mapped loopback
    if (
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80:') ||
      host.startsWith('::ffff:127.') ||
      host.startsWith('::ffff:10.') ||
      host.startsWith('::ffff:169.254.') ||
      host.startsWith('::ffff:192.168.')
    ) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

async function dispatchOptionalInviteWebhook(payload: {
  toEmail: string;
  organizationName: string;
  inviterName: string;
  roleName: string;
  inviteUrl: string;
  expiresAt: string;
}): Promise<'webhook_sent' | 'link_only'> {
  const webhookUrl = process.env.EMAIL_WEBHOOK_URL?.trim();
  if (!webhookUrl || !isSafePublicHttpsUrl(webhookUrl)) return 'link_only';

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(webhookUrl, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        ...(process.env.EMAIL_WEBHOOK_SECRET
          ? { Authorization: `Bearer ${process.env.EMAIL_WEBHOOK_SECRET}` }
          : {}),
      },
      body: JSON.stringify({
        type: 'team_invitation',
        ...payload,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    return res.ok ? 'webhook_sent' : 'link_only';
  } catch {
    return 'link_only';
  }
}

export async function createTeamInvitation(
  actor: AuthenticatedContext,
  input: {
    email: string;
    roleName: CanonicalRoleName;
    department?: string;
    jobTitle?: string;
  },
  appOrigin: string,
  meta: RequestMeta = {},
) {
  if (actor.role.name !== 'super_admin' && actor.role.name !== 'org_admin') {
    throw new ForbiddenError('Only Organization Admins and Super Admins can invite members.');
  }
  if (input.roleName === 'super_admin' && actor.role.name !== 'super_admin') {
    throw new ForbiddenError('Only a Super Admin can invite another Super Admin.');
  }

  const normalizedEmail = input.email.trim().toLowerCase();

  const [existingUser] = await db
    .select({ id: users.id, organizationId: users.organizationId })
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  if (existingUser) {
    if (existingUser.organizationId === actor.organization.id) {
      throw new AppError(
        'This email address already belongs to a member of your organization.',
        409,
        'ALREADY_MEMBER',
      );
    }
    throw new AppError(
      'An EnterpriseIQ account with this email address already exists.',
      409,
      'EMAIL_EXISTS',
    );
  }

  // Revoke any previous pending invitations for the same email in this organization
  await db
    .update(teamInvitations)
    .set({ status: 'revoked' })
    .where(
      and(
        eq(teamInvitations.organizationId, actor.organization.id),
        eq(teamInvitations.email, normalizedEmail),
        eq(teamInvitations.status, 'pending'),
      ),
    );

  const rawToken = generateSecureToken(32);
  const tokenHash = hashOpaqueToken(rawToken);
  const expiresAt = new Date(Date.now() + INVITE_EXPIRY_DAYS * 24 * 60 * 60 * 1000);

  const [created] = await db
    .insert(teamInvitations)
    .values({
      organizationId: actor.organization.id,
      invitedBy: actor.user.id,
      email: normalizedEmail,
      roleName: input.roleName,
      department: input.department?.trim() || 'General',
      jobTitle: input.jobTitle?.trim() || 'Team Member',
      tokenHash,
      status: 'pending',
      expiresAt,
    })
    .returning();

  const cleanOrigin = appOrigin.replace(/\/+$/, '');
  const inviteUrl = `${cleanOrigin}/auth?invite=${encodeURIComponent(rawToken)}`;

  const deliveryStatus = await dispatchOptionalInviteWebhook({
    toEmail: normalizedEmail,
    organizationName: actor.organization.name,
    inviterName: actor.user.fullName,
    roleName: input.roleName,
    inviteUrl,
    expiresAt: expiresAt.toISOString(),
  });

  await recordAuditLog({
    organizationId: actor.organization.id,
    userId: actor.user.id,
    action: 'org.invitation_created',
    resourceType: 'invitation',
    resourceId: created.id,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    details: {
      invitedEmail: normalizedEmail,
      roleName: input.roleName,
      deliveryStatus,
    },
  });

  return {
    invitation: {
      id: created.id,
      email: created.email,
      roleName: created.roleName as CanonicalRoleName,
      department: created.department,
      jobTitle: created.jobTitle,
      status: created.status,
      expiresAt: created.expiresAt.toISOString(),
      acceptedAt: created.acceptedAt ? created.acceptedAt.toISOString() : null,
      createdAt: created.createdAt.toISOString(),
      invitedByName: actor.user.fullName,
    },
    inviteUrl,
    deliveryStatus,
  };
}

export async function listTeamInvitations(organizationId: string) {
  const rows = await db
    .select({
      invitation: teamInvitations,
      inviterName: users.fullName,
      inviterEmail: users.email,
    })
    .from(teamInvitations)
    .leftJoin(users, eq(teamInvitations.invitedBy, users.id))
    .where(eq(teamInvitations.organizationId, organizationId))
    .orderBy(desc(teamInvitations.createdAt))
    .limit(100);

  const now = Date.now();
  return rows.map(({ invitation, inviterName, inviterEmail }) => {
    const computedStatus =
      invitation.status === 'pending' && invitation.expiresAt.getTime() <= now
        ? 'expired'
        : invitation.status;

    return {
      id: invitation.id,
      email: invitation.email,
      roleName: invitation.roleName as CanonicalRoleName,
      department: invitation.department,
      jobTitle: invitation.jobTitle,
      status: computedStatus,
      expiresAt: invitation.expiresAt.toISOString(),
      acceptedAt: invitation.acceptedAt ? invitation.acceptedAt.toISOString() : null,
      createdAt: invitation.createdAt.toISOString(),
      invitedByName: inviterName ?? inviterEmail ?? 'Administrator',
    };
  });
}

export async function revokeTeamInvitation(
  actor: AuthenticatedContext,
  invitationId: string,
  meta: RequestMeta = {},
) {
  if (actor.role.name !== 'super_admin' && actor.role.name !== 'org_admin') {
    throw new ForbiddenError('Only Organization Admins and Super Admins can revoke invitations.');
  }

  const [existing] = await db
    .select()
    .from(teamInvitations)
    .where(
      and(
        eq(teamInvitations.id, invitationId),
        eq(teamInvitations.organizationId, actor.organization.id),
      ),
    )
    .limit(1);

  if (!existing) {
    throw new NotFoundError('Invitation not found');
  }
  if (existing.status !== 'pending') {
    throw new ValidationError('Only pending invitations can be revoked');
  }

  await db
    .update(teamInvitations)
    .set({ status: 'revoked' })
    .where(eq(teamInvitations.id, existing.id));

  await recordAuditLog({
    organizationId: actor.organization.id,
    userId: actor.user.id,
    action: 'org.invitation_revoked',
    resourceType: 'invitation',
    resourceId: existing.id,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    details: { invitedEmail: existing.email },
  });

  return { revoked: true, id: existing.id };
}

export async function previewTeamInvitation(rawToken: string) {
  await ensureDefaultRolesSeeded();
  const tokenHash = hashOpaqueToken(rawToken.trim());

  const [row] = await db
    .select({
      invitation: teamInvitations,
      orgName: organizations.name,
      orgSlug: organizations.slug,
      roleDisplayName: roles.displayName,
    })
    .from(teamInvitations)
    .innerJoin(organizations, eq(teamInvitations.organizationId, organizations.id))
    .leftJoin(roles, eq(teamInvitations.roleName, roles.name))
    .where(
      and(
        eq(teamInvitations.tokenHash, tokenHash),
        eq(teamInvitations.status, 'pending'),
        gt(teamInvitations.expiresAt, new Date()),
      ),
    )
    .limit(1);

  if (!row) {
    throw new NotFoundError('This invitation link is invalid, revoked, or has expired.');
  }

  return {
    email: row.invitation.email,
    organizationName: row.orgName,
    organizationSlug: row.orgSlug,
    roleName: row.invitation.roleName as CanonicalRoleName,
    roleDisplayName: row.roleDisplayName ?? row.invitation.roleName,
    department: row.invitation.department,
    jobTitle: row.invitation.jobTitle,
    expiresAt: row.invitation.expiresAt.toISOString(),
  };
}

export async function resolveAndValidateInvitationForEmail(
  rawToken: string,
  email: string,
) {
  const tokenHash = hashOpaqueToken(rawToken.trim());
  const normalizedEmail = email.trim().toLowerCase();

  const [row] = await db
    .select({
      invitation: teamInvitations,
      organization: organizations,
    })
    .from(teamInvitations)
    .innerJoin(organizations, eq(teamInvitations.organizationId, organizations.id))
    .where(
      and(
        eq(teamInvitations.tokenHash, tokenHash),
        eq(teamInvitations.status, 'pending'),
        gt(teamInvitations.expiresAt, new Date()),
      ),
    )
    .limit(1);

  if (!row) {
    throw new ValidationError('Invitation token is invalid, already used, or has expired.');
  }

  if (row.invitation.email.toLowerCase() !== normalizedEmail) {
    throw new ForbiddenError(
      `This invitation was issued for ${row.invitation.email}. Please register or sign in with that email address.`,
    );
  }

  return row;
}

export async function markInvitationAccepted(invitationId: string, userId: string): Promise<void> {
  await db
    .update(teamInvitations)
    .set({
      status: 'accepted',
      acceptedAt: new Date(),
      acceptedByUserId: userId,
    })
    .where(eq(teamInvitations.id, invitationId));
}
