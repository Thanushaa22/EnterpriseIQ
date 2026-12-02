import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { sanitizeMarkdownUrl } from '../../src/components/ui/SafeMarkdown.tsx';
import { createApiApp } from '../app.ts';
import { sanitizeValue } from '../middleware/sanitize.ts';
import { sanitizeFileName } from '../services/documentParser.service.ts';
import { isSafePublicHttpsUrl } from '../services/invitation.service.ts';

describe('Security Hardening Verification Suite', () => {
  const app = createApiApp();
  const runId = crypto.randomBytes(4).toString('hex');

  it('enforces strict CORS allowlist without wildcard origins', async () => {
    const denied = await request(app)
      .get('/api/health')
      .set('Origin', 'https://attacker.evil.example');
    expect(denied.status).toBe(403);
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();

    const allowed = await request(app)
      .get('/api/health')
      .set('Origin', 'http://localhost:3000');
    expect(allowed.status).toBe(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(allowed.headers['access-control-allow-origin']).not.toBe('*');
  });

  it('sets comprehensive security headers, no-store API cache, and HSTS over HTTPS', async () => {
    const res = await request(app)
      .get('/api/health')
      .set('X-Forwarded-Proto', 'https');

    expect(res.status).toBe(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(res.headers['x-permitted-cross-domain-policies']).toBe('none');
    expect(res.headers['strict-transport-security']).toContain('max-age=31536000');
    expect(res.headers['cache-control']).toContain('no-store');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
  });

  it('protects admin routes and architecture blueprint with authentication and admin RBAC', async () => {
    expect((await request(app).get('/api/system/architecture')).status).toBe(401);
    expect((await request(app).get('/api/admin/ai-config')).status).toBe(401);
    expect((await request(app).get('/api/admin/audit-logs')).status).toBe(401);

    const adminRes = await request(app).post('/api/auth/register').send({
      email: `sec-admin-${runId}@enterprise-test.example`,
      password: 'EnterprisePassword!2026',
      fullName: 'Sec Admin',
      organizationName: `Sec Org ${runId}`,
    });
    expect(adminRes.status).toBe(201);
    const adminToken = adminRes.body.tokens.accessToken;
    const orgSlug = adminRes.body.organization.slug;

    const empRes = await request(app).post('/api/auth/register').send({
      email: `sec-emp-${runId}@enterprise-test.example`,
      password: 'EnterprisePassword!2026',
      fullName: 'Sec Employee',
      organizationSlug: orgSlug,
    });
    expect(empRes.status).toBe(201);
    const empToken = empRes.body.tokens.accessToken;

    // Employee must be denied on all admin endpoints
    expect(
      (await request(app).get('/api/system/architecture').set('Authorization', `Bearer ${empToken}`)).status,
    ).toBe(403);
    expect(
      (await request(app).get('/api/admin/ai-config').set('Authorization', `Bearer ${empToken}`)).status,
    ).toBe(403);
    expect(
      (await request(app).get('/api/admin/audit-logs').set('Authorization', `Bearer ${empToken}`)).status,
    ).toBe(403);

    // Admin succeeds on all admin endpoints
    expect(
      (await request(app).get('/api/system/architecture').set('Authorization', `Bearer ${adminToken}`)).status,
    ).toBe(200);
    expect(
      (await request(app).get('/api/admin/ai-config').set('Authorization', `Bearer ${adminToken}`)).status,
    ).toBe(200);
    expect(
      (await request(app).get('/api/admin/audit-logs').set('Authorization', `Bearer ${adminToken}`)).status,
    ).toBe(200);
  });

  it('applies stricter brute-force rate limits on auth endpoints', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'WrongPassword123!' });
    expect(res.status).toBe(401);
    expect(res.headers['x-ratelimit-limit']).toBe('25');
  });

  it('sanitizes control characters, null bytes, prototype pollution, filenames, URLs, and SSRF targets', () => {
    const sanitized = sanitizeValue(
      JSON.parse('{"name":"Alice\\u0000\\u0007","__proto__":{"polluted":true},"nested":{"constructor":"bad"}}'),
    ) as Record<string, unknown>;
    expect(sanitized.name).toBe('Alice');
    expect(Object.prototype.hasOwnProperty.call(sanitized, '__proto__')).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    // Path traversal & dotfile filename sanitization
    expect(sanitizeFileName('../../.env')).toBe('env');
    expect(sanitizeFileName('..\\..\\etc\\passwd')).not.toContain('..');
    expect(sanitizeFileName('..\\..\\etc\\passwd')).not.toContain('/');

    // Markdown XSS URL allowlist
    expect(sanitizeMarkdownUrl('javascript:alert(1)')).toBe('');
    expect(sanitizeMarkdownUrl('data:text/html,<script>alert(1)</script>')).toBe('');
    expect(sanitizeMarkdownUrl('vbscript:msgbox(1)')).toBe('');
    expect(sanitizeMarkdownUrl('https://docs.example.com/policy')).toBe(
      'https://docs.example.com/policy',
    );
    expect(sanitizeMarkdownUrl('#section-1')).toBe('#section-1');

    // Outbound webhook SSRF protection
    expect(isSafePublicHttpsUrl('http://hooks.example.com/invite')).toBe(false);
    expect(isSafePublicHttpsUrl('https://127.0.0.1/hook')).toBe(false);
    expect(isSafePublicHttpsUrl('https://localhost/hook')).toBe(false);
    expect(isSafePublicHttpsUrl('https://169.254.169.254/latest/meta-data/')).toBe(false);
    expect(isSafePublicHttpsUrl('https://10.0.0.5/internal')).toBe(false);
    expect(isSafePublicHttpsUrl('https://192.168.1.10/internal')).toBe(false);
    expect(isSafePublicHttpsUrl('https://metadata.google.internal/computeMetadata/v1/')).toBe(false);
    expect(isSafePublicHttpsUrl('https://hooks.slack.com/services/T000/B000/XXXX')).toBe(true);
  });
});
