import crypto from 'node:crypto';
import { inArray } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { db } from '../../src/db/index.ts';
import { organizations } from '../../src/db/schema.ts';
import { createApiApp } from '../app.ts';

describe('Team Invitations, Google Drive Guards & Sample Seeding RBAC', () => {
  const target = process.env.TEST_API_BASE_URL || createApiApp();
  const runId = crypto.randomBytes(4).toString('hex');
  const createdOrgIds: string[] = [];

  const adminEmail = `inv-admin-${runId}@enterprise-test.example`;
  const invitedManagerEmail = `inv-mgr-${runId}@enterprise-test.example`;
  const revokedInviteeEmail = `inv-revoked-${runId}@enterprise-test.example`;
  const employeeEmail = `inv-emp-${runId}@enterprise-test.example`;
  const password = 'EnterprisePassword!2026';

  let orgId = '';
  let orgSlug = '';
  let adminAccess = '';
  let employeeAccess = '';
  let managerInviteToken = '';
  let revokedInviteId = '';

  afterAll(async () => {
    if (createdOrgIds.length > 0 && !process.env.TEST_API_BASE_URL) {
      await db.delete(organizations).where(inArray(organizations.id, createdOrgIds));
    }
  });

  it('registers organization admin and standard employee for RBAC checks', async () => {
    const adminRes = await request(target).post('/api/auth/register').send({
      email: adminEmail,
      password,
      fullName: 'Dana Park',
      organizationName: `Invite Test Org ${runId}`,
    });
    expect(adminRes.status).toBe(201);
    orgId = adminRes.body.organization.id;
    orgSlug = adminRes.body.organization.slug;
    adminAccess = adminRes.body.tokens.accessToken;
    createdOrgIds.push(orgId);

    const empRes = await request(target).post('/api/auth/register').send({
      email: employeeEmail,
      password,
      fullName: 'Evan Brooks',
      organizationSlug: orgSlug,
    });
    expect(empRes.status).toBe(201);
    expect(empRes.body.role.name).toBe('employee');
    employeeAccess = empRes.body.tokens.accessToken;
  });

  it('blocks employees from creating/listing invitations, seeding samples, or importing from Drive', async () => {
    const createInvRes = await request(target)
      .post('/api/auth/invitations')
      .set('Authorization', `Bearer ${employeeAccess}`)
      .send({ email: invitedManagerEmail, roleName: 'manager' });
    expect(createInvRes.status).toBe(403);

    const listInvRes = await request(target)
      .get('/api/auth/invitations')
      .set('Authorization', `Bearer ${employeeAccess}`);
    expect(listInvRes.status).toBe(403);

    const seedRes = await request(target)
      .post('/api/knowledge-bases/seed-samples')
      .set('Authorization', `Bearer ${employeeAccess}`);
    expect(seedRes.status).toBe(403);

    const driveRes = await request(target)
      .get('/api/integrations/google-drive/files')
      .set('Authorization', `Bearer ${employeeAccess}`);
    expect(driveRes.status).toBe(403);
  });

  it('creates a manager invitation, previews it, enforces email binding, and consumes token once', async () => {
    const createRes = await request(target)
      .post('/api/auth/invitations')
      .set('Authorization', `Bearer ${adminAccess}`)
      .send({
        email: invitedManagerEmail,
        roleName: 'manager',
        department: 'Security',
        jobTitle: 'Security Lead',
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.invitation.email).toBe(invitedManagerEmail);
    expect(createRes.body.invitation.roleName).toBe('manager');
    expect(createRes.body.inviteUrl).toContain('/auth?invite=');

    const parsedUrl = new URL(createRes.body.inviteUrl);
    managerInviteToken = parsedUrl.searchParams.get('invite') ?? '';
    expect(managerInviteToken.length).toBeGreaterThan(20);

    // Preview succeeds publicly
    const previewRes = await request(target)
      .get('/api/auth/invitations/preview')
      .query({ token: managerInviteToken });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.invitation.email).toBe(invitedManagerEmail);
    expect(previewRes.body.invitation.roleName).toBe('manager');

    // Mismatched email must be rejected with 403
    const mismatchRes = await request(target).post('/api/auth/register').send({
      email: `wrong-user-${runId}@enterprise-test.example`,
      password,
      fullName: 'Wrong Email',
      inviteToken: managerInviteToken,
    });
    expect(mismatchRes.status).toBe(403);

    // Matching email joins the org with assigned manager role & department
    const acceptRes = await request(target).post('/api/auth/register').send({
      email: invitedManagerEmail,
      password,
      fullName: 'Morgan Chen',
      inviteToken: managerInviteToken,
    });
    expect(acceptRes.status).toBe(201);
    expect(acceptRes.body.organization.id).toBe(orgId);
    expect(acceptRes.body.role.name).toBe('manager');
    expect(acceptRes.body.user.department).toBe('Security');
    expect(acceptRes.body.user.jobTitle).toBe('Security Lead');

    // Token cannot be previewed or reused after acceptance
    const reusePreview = await request(target)
      .get('/api/auth/invitations/preview')
      .query({ token: managerInviteToken });
    expect(reusePreview.status).toBe(404);
  });

  it('revokes pending invitations cleanly', async () => {
    const createRes = await request(target)
      .post('/api/auth/invitations')
      .set('Authorization', `Bearer ${adminAccess}`)
      .send({
        email: revokedInviteeEmail,
        roleName: 'employee',
      });
    expect(createRes.status).toBe(201);
    revokedInviteId = createRes.body.invitation.id;
    const token = new URL(createRes.body.inviteUrl).searchParams.get('invite') ?? '';

    const revokeRes = await request(target)
      .delete(`/api/auth/invitations/${revokedInviteId}`)
      .set('Authorization', `Bearer ${adminAccess}`);
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body.revoked).toBe(true);

    const previewAfterRevoke = await request(target)
      .get('/api/auth/invitations/preview')
      .query({ token });
    expect(previewAfterRevoke.status).toBe(404);
  });

  it('validates Google Drive token presence and file ID format on integration routes', async () => {
    const missingTokenRes = await request(target)
      .get('/api/integrations/google-drive/files')
      .set('Authorization', `Bearer ${adminAccess}`);
    expect(missingTokenRes.status).toBe(401);

    const invalidPayloadRes = await request(target)
      .post('/api/integrations/google-drive/import')
      .set('Authorization', `Bearer ${adminAccess}`)
      .set('X-Google-Access-Token', 'placeholder-invalid-token-length-check')
      .send({
        fileIds: ['../../etc/passwd'],
        knowledgeBaseId: '00000000-0000-4000-8000-000000000000',
      });
    expect(invalidPayloadRes.status).toBe(400);
  });
});
