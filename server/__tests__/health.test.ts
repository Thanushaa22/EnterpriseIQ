import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApiApp } from '../app.ts';
import { healthResponseSchema } from '../schemas/common.schema.ts';

describe('Phase 1 Backend Foundation', () => {
  const app = createApiApp();

  it('GET /api/health returns valid schema, request ID, and security headers', async () => {
    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.headers['x-request-id']).toBeTruthy();
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-ratelimit-limit']).toBeTruthy();
    expect(response.headers['x-powered-by']).toBeUndefined();

    const parsed = healthResponseSchema.safeParse(response.body);
    expect(parsed.success).toBe(true);
    expect(response.body.service).toBe('enterprise-iq-api');
    expect(response.body.phase).toBe(9);
  });

  it('GET /api/system/architecture requires authentication and blocks public schema disclosure', async () => {
    const response = await request(app).get('/api/system/architecture');
    expect(response.status).toBe(401);
  });

  it('returns structured JSON 404 for unknown /api routes', async () => {
    const response = await request(app).get('/api/does-not-exist');

    expect(response.status).toBe(404);
    expect(response.body.error).toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(response.body.error.requestId).toBeTruthy();
  });

  it('never leaks GEMINI_API_KEY in health responses', async () => {
    const healthRes = await request(app).get('/api/health');

    const combined = JSON.stringify(healthRes.body);
    expect(combined).not.toContain('AIza');
    expect(combined).not.toContain('MY_GEMINI_API_KEY');
  });
});
