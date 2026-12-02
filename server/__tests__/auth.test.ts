import crypto from 'node:crypto';
import { inArray } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { db } from '../../src/db/index.ts';
import { organizations } from '../../src/db/schema.ts';
import { createApiApp } from '../app.ts';

describe('Phase 2 Authentication, RBAC & Tenant Isolation', () => {
  const app = createApiApp();
  const runId = crypto.randomBytes(4).toString('hex');
  const createdOrgIds: string[] = [];

  const orgAAdminEmail = `admin-a-${runId}@acme-test.example`;
  const orgAEmployeeEmail = `emp-a-${runId}@acme-test.example`;
  const orgBAdminEmail = `admin-b-${runId}@beta-test.example`;
  const strongPassword = 'EnterprisePassword!2026';

  let orgASlug = '';
  let orgAAdminAccess = '';
  let orgAAdminRefresh = '';
  let orgAEmployeeId = '';
  let orgAEmployeeAccess = '';
  let orgBAdminAccess = '';

  afterAll(async () => {
    if (createdOrgIds.length > 0) {
      await db.delete(organizations).where(inArray(organizations.id, createdOrgIds));
    }
  });

  it('registers Org A creator as Organization Admin with hashed password and JWT tokens', async () => {
    const res = await request(app).post('/api/auth/register').send({
      email: orgAAdminEmail,
      password: strongPassword,
      fullName: 'Alice Mercer',
      organizationName: `Acme Test ${runId}`,
      department: 'Engineering',
      jobTitle: 'VP Engineering',
    });

    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe(orgAAdminEmail);
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(res.body.role.name).toBe('org_admin');
    expect(res.body.tokens.accessToken).toBeTruthy();
    expect(res.body.tokens.refreshToken).toBeTruthy();

    createdOrgIds.push(res.body.organization.id);
    orgASlug = res.body.organization.slug;
    orgAAdminAccess = res.body.tokens.accessToken;
    orgAAdminRefresh = res.body.tokens.refreshToken;
  });

  it('rejects duplicate email registration with 409', async () => {
    const res = await request(app).post('/api/auth/register').send({
      email: orgAAdminEmail,
      password: strongPassword,
      fullName: 'Duplicate User',
      organizationName: 'Another Org',
    });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_EXISTS');
  });

  it('rejects invalid password with uniform 401 and authenticates valid login', async () => {
    const badRes = await request(app).post('/api/auth/login').send({
      email: orgAAdminEmail,
      password: 'WrongPassword123!',
    });
    expect(badRes.status).toBe(401);

    const goodRes = await request(app).post('/api/auth/login').send({
      email: orgAAdminEmail,
      password: strongPassword,
    });
    expect(goodRes.status).toBe(200);
    expect(goodRes.body.tokens.accessToken).toBeTruthy();
    orgAAdminAccess = goodRes.body.tokens.accessToken;
    orgAAdminRefresh = goodRes.body.tokens.refreshToken;
  });

  it('protects /api/auth/me and updates profile fields', async () => {
    const unauth = await request(app).get('/api/auth/me');
    expect(unauth.status).toBe(401);

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${orgAAdminAccess}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.fullName).toBe('Alice Mercer');

    const updateRes = await request(app)
      .put('/api/auth/me')
      .set('Authorization', `Bearer ${orgAAdminAccess}`)
      .send({ department: 'Platform Architecture', jobTitle: 'CTO' });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.user.department).toBe('Platform Architecture');
    expect(updateRes.body.user.jobTitle).toBe('CTO');
  });

  it('rotates JWT refresh tokens and invalidates replayed tokens', async () => {
    const firstRefresh = orgAAdminRefresh;
    const refreshRes = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: firstRefresh });

    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.tokens.refreshToken).not.toBe(firstRefresh);

    const nextRefresh = refreshRes.body.tokens.refreshToken;
    orgAAdminAccess = refreshRes.body.tokens.accessToken;

    // Replaying the old rotated refresh token must fail AND revoke the active session
    const replayRes = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: firstRefresh });
    expect(replayRes.status).toBe(401);

    const revokedAfterReplay = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: nextRefresh });
    expect(revokedAfterReplay.status).toBe(401);

    // Re-authenticate cleanly for subsequent RBAC tests
    const relogin = await request(app).post('/api/auth/login').send({
      email: orgAAdminEmail,
      password: strongPassword,
    });
    expect(relogin.status).toBe(200);
    orgAAdminAccess = relogin.body.tokens.accessToken;
    orgAAdminRefresh = relogin.body.tokens.refreshToken;
  });

  it('enforces 4-tier RBAC and cross-organization isolation', async () => {
    // 1. Employee joins Org A via workspace code
    const empRes = await request(app).post('/api/auth/register').send({
      email: orgAEmployeeEmail,
      password: strongPassword,
      fullName: 'Ben Rivera',
      organizationSlug: orgASlug,
    });
    expect(empRes.status).toBe(201);
    expect(empRes.body.role.name).toBe('employee');
    orgAEmployeeId = empRes.body.user.id;
    orgAEmployeeAccess = empRes.body.tokens.accessToken;

    // 2. Employee cannot list org members or modify roles (403)
    const empMembersRes = await request(app)
      .get('/api/auth/organization/members')
      .set('Authorization', `Bearer ${orgAEmployeeAccess}`);
    expect(empMembersRes.status).toBe(403);

    const empEscalateRes = await request(app)
      .patch(`/api/auth/organization/members/${orgAEmployeeId}/role`)
      .set('Authorization', `Bearer ${orgAEmployeeAccess}`)
      .send({ roleName: 'org_admin' });
    expect(empEscalateRes.status).toBe(403);

    // 3. Org A Admin can promote Employee to Manager, but cannot grant Super Admin
    const superAdminAttempt = await request(app)
      .patch(`/api/auth/organization/members/${orgAEmployeeId}/role`)
      .set('Authorization', `Bearer ${orgAAdminAccess}`)
      .send({ roleName: 'super_admin' });
    expect(superAdminAttempt.status).toBe(403);

    const promoteRes = await request(app)
      .patch(`/api/auth/organization/members/${orgAEmployeeId}/role`)
      .set('Authorization', `Bearer ${orgAAdminAccess}`)
      .send({ roleName: 'manager' });
    expect(promoteRes.status).toBe(200);
    expect(promoteRes.body.member.role.name).toBe('manager');

    // 4. Separate Organization B Admin cannot view or modify Org A members
    const orgBRes = await request(app).post('/api/auth/register').send({
      email: orgBAdminEmail,
      password: strongPassword,
      fullName: 'Clara Vance',
      organizationName: `Beta Corp ${runId}`,
    });
    expect(orgBRes.status).toBe(201);
    createdOrgIds.push(orgBRes.body.organization.id);
    orgBAdminAccess = orgBRes.body.tokens.accessToken;

    const crossTenantRes = await request(app)
      .patch(`/api/auth/organization/members/${orgAEmployeeId}/role`)
      .set('Authorization', `Bearer ${orgBAdminAccess}`)
      .send({ roleName: 'employee' });
    expect(crossTenantRes.status).toBe(404);
  });

  it('revokes refresh session on logout and returns safe forgot-password response', async () => {
    const forgotRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: orgAAdminEmail });
    expect(forgotRes.status).toBe(200);
    expect(forgotRes.body.message).toContain('password reset instructions');
    expect(forgotRes.body.token).toBeUndefined();

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${orgAAdminAccess}`);
    expect(logoutRes.status).toBe(200);

    const afterLogoutRefresh = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: orgAAdminRefresh });
    expect(afterLogoutRefresh.status).toBe(401);
  });
});
