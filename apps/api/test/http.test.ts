import type { NestExpressApplication } from '@nestjs/platform-express';
import { ProblemDetails } from '@storeforge/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isOriginAllowed } from '../src/platform/http/index.js';
import { PlatformTestController, createTestApp } from './support/app.js';
import { ADMIN_ORIGIN, testConfig } from './support/config.js';

let app: NestExpressApplication;
const http = () => request(app.getHttpServer());

beforeAll(async () => {
  app = await createTestApp(testConfig(), [PlatformTestController]);
});

afterAll(async () => {
  await app?.close();
});

function expectProblem(res: request.Response, status: number, code: string): ProblemDetails {
  expect(res.status).toBe(status);
  expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
  const problem = ProblemDetails.parse(res.body);
  expect(problem.code).toBe(code);
  expect(problem.requestId).toBe(res.headers['x-request-id']);
  return problem;
}

describe('request id', () => {
  it('generates a UUID and echoes it', async () => {
    const res = await http().get('/api/v1/health/live').expect(200);
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('accepts a sane incoming X-Request-Id', async () => {
    const res = await http().get('/api/v1/health/live').set('X-Request-Id', 'edge-01JF2ABC.42');
    expect(res.headers['x-request-id']).toBe('edge-01JF2ABC.42');
  });

  it('replaces an unsafe or oversized X-Request-Id', async () => {
    for (const bad of ['<script>alert(1)</script>', 'a'.repeat(200), 'short', 'has space here']) {
      const res = await http().get('/api/v1/health/live').set('X-Request-Id', bad);
      expect(res.headers['x-request-id']).not.toBe(bad);
      expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    }
  });
});

describe('problem details', () => {
  it('answers an unknown route with a 404 problem carrying the request id', async () => {
    const res = await http().get('/api/v1/does-not-exist').set('X-Request-Id', 'trace-12345678');
    const problem = expectProblem(res, 404, 'NOT_FOUND');
    expect(problem.requestId).toBe('trace-12345678');
    expect(problem.title).toBe('Not Found');
  });

  it('never leaks stack traces, SQL or error messages in a 500', async () => {
    const res = await http().get('/api/v1/__test/boom');
    const problem = expectProblem(res, 500, 'INTERNAL_ERROR');
    expect(problem.detail).toBeUndefined();
    const raw = res.text;
    expect(raw).not.toMatch(/secret_customer_table|select \*|42P01|SQL internals/);
    expect(raw).not.toMatch(/\bat .*\(|\.ts:\d+|node_modules|Error:/);
  });

  it('turns malformed JSON into a 400 problem', async () => {
    const res = await http()
      .post('/api/v1/__test/plain')
      .set('Content-Type', 'application/json')
      .send('{"name": ');
    expect(expectProblem(res, 400, 'BAD_REQUEST').detail).toBe(
      'The request body is not valid JSON.',
    );
    expect(res.text).not.toMatch(/Unexpected|SyntaxError|position/);
  });

  it('rejects a JSON body over 1 MB with a 413 problem', async () => {
    const big = JSON.stringify({ name: 'x'.repeat(1024 * 1024 + 10) });
    const res = await http()
      .post('/api/v1/__test/plain')
      .set('Content-Type', 'application/json')
      .send(big);
    expectProblem(res, 413, 'PAYLOAD_TOO_LARGE');
  });

  it('does not send X-Powered-By', async () => {
    const res = await http().get('/api/v1/health/live');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('Zod validation pipe', () => {
  it('returns a 422 problem with field errors', async () => {
    const res = await http()
      .post('/api/v1/__test/echo')
      .send({ name: '', price: { amount: 12.5, currency: 'npr' }, items: [{ quantity: 99 }] });
    const problem = expectProblem(res, 422, 'VALIDATION_FAILED');
    expect(problem.errors).toEqual(
      expect.arrayContaining([
        { path: 'name', code: 'too_small' },
        { path: 'price.amount', code: 'invalid_type' },
        { path: 'price.currency', code: 'invalid_format' },
        { path: 'items[0].quantity', code: 'too_big' },
      ]),
    );
  });

  it('passes the parsed value to the handler', async () => {
    const body = {
      name: 'Tea',
      price: { amount: 125000, currency: 'NPR' },
      items: [{ quantity: 2 }],
    };
    const res = await http().post('/api/v1/__test/echo').send(body);
    expect(res.status).toBe(201);
    expect(res.body).toEqual(body);
  });

  it('rejects unknown fields at any depth (mass assignment) instead of dropping them', async () => {
    const body = {
      name: 'Tea',
      price: { amount: 125000, currency: 'NPR', paidAt: '2026-12-01' },
      items: [{ quantity: 2 }, { quantity: 1, role: 'owner' }],
      tenantId: '0193f9a0-0000-7000-8000-000000000000',
    };
    const res = await http().post('/api/v1/__test/echo').send(body);
    expect(expectProblem(res, 422, 'VALIDATION_FAILED').errors).toEqual([
      { path: 'price.paidAt', code: 'unrecognized_keys' },
      { path: 'items[1].role', code: 'unrecognized_keys' },
      { path: 'tenantId', code: 'unrecognized_keys' },
    ]);
  });

  it('accepts extra keys only where the schema says so with z.looseObject', async () => {
    const res = await http()
      .post('/api/v1/__test/loose')
      .send({ name: 'x', metadata: { anything: true } });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ name: 'x', metadata: { anything: true } });
  });

  it('rejects unknown query parameters', async () => {
    const res = await http().get('/api/v1/__test/page?limit=5&status=paid');
    expect(expectProblem(res, 422, 'VALIDATION_FAILED').errors).toEqual([
      { path: 'status', code: 'unrecognized_keys' },
    ]);
  });

  it('coerces and limits query parameters', async () => {
    await http().get('/api/v1/__test/page?limit=50').expect(200, { limit: 50 });
    await http().get('/api/v1/__test/page').expect(200, { limit: 25 });
    const res = await http().get('/api/v1/__test/page?limit=101');
    expect(expectProblem(res, 422, 'VALIDATION_FAILED').errors).toEqual([
      { path: 'limit', code: 'too_big' },
    ]);
  });
});

describe('Origin guard', () => {
  const cookie = '__Host-staff_session=abc';

  it('blocks a cookie POST from another origin', async () => {
    const res = await http()
      .post('/api/v1/__test/plain')
      .set('Cookie', cookie)
      .set('Origin', 'https://shop.test.example');
    expectProblem(res, 403, 'ORIGIN_NOT_ALLOWED');
  });

  it('blocks a cookie POST with no Origin and no Sec-Fetch-Site', async () => {
    const res = await http().post('/api/v1/__test/plain').set('Cookie', cookie);
    expectProblem(res, 403, 'ORIGIN_NOT_ALLOWED');
  });

  it('blocks a same-site request even when Origin is spoofed to match', async () => {
    const res = await http()
      .post('/api/v1/__test/plain')
      .set('Cookie', cookie)
      .set('Origin', ADMIN_ORIGIN)
      .set('Sec-Fetch-Site', 'same-site');
    expectProblem(res, 403, 'ORIGIN_NOT_ALLOWED');
  });

  it('blocks DELETE, PUT and PATCH the same way', async () => {
    for (const method of ['delete', 'put', 'patch'] as const) {
      const res = await http()[method]('/api/v1/__test/plain').set('Cookie', cookie);
      expectProblem(res, 403, 'ORIGIN_NOT_ALLOWED');
      const ok = await http()[method]('/api/v1/__test/plain').set('Authorization', 'Bearer t');
      expect(ok.status).toBe(200);
    }
  });

  it('allows a cookie POST from the dashboard origin', async () => {
    await http()
      .post('/api/v1/__test/plain')
      .set('Cookie', cookie)
      .set('Origin', ADMIN_ORIGIN)
      .expect(201, { ok: true });
  });

  it('allows a cookie POST marked Sec-Fetch-Site: same-origin', async () => {
    await http()
      .post('/api/v1/__test/plain')
      .set('Cookie', cookie)
      .set('Sec-Fetch-Site', 'same-origin')
      .expect(201, { ok: true });
  });

  it('does not affect requests without cookies (bearer tokens, API keys)', async () => {
    await http()
      .post('/api/v1/__test/plain')
      .set('Authorization', 'Bearer sk_org_test')
      .set('Origin', 'https://elsewhere.example')
      .expect(201, { ok: true });
  });

  it('does not affect safe methods', async () => {
    await http()
      .get('/api/v1/health/live')
      .set('Cookie', cookie)
      .set('Origin', 'https://elsewhere.example')
      .expect(200);
  });

  it('isOriginAllowed covers the rule table', () => {
    const base = { method: 'POST', allowedOrigin: ADMIN_ORIGIN };
    expect(
      isOriginAllowed({ ...base, cookie: undefined, origin: undefined, secFetchSite: undefined }),
    ).toBe(true);
    expect(
      isOriginAllowed({ ...base, cookie: '', origin: 'https://x', secFetchSite: 'cross-site' }),
    ).toBe(true);
    expect(
      isOriginAllowed({ ...base, cookie: 'a=b', origin: ADMIN_ORIGIN, secFetchSite: undefined }),
    ).toBe(true);
    expect(
      isOriginAllowed({ ...base, cookie: 'a=b', origin: undefined, secFetchSite: 'same-origin' }),
    ).toBe(true);
    expect(
      isOriginAllowed({ ...base, cookie: 'a=b', origin: ADMIN_ORIGIN, secFetchSite: 'cross-site' }),
    ).toBe(false);
    expect(
      isOriginAllowed({
        ...base,
        cookie: 'a=b',
        origin: `${ADMIN_ORIGIN}.evil`,
        secFetchSite: undefined,
      }),
    ).toBe(false);
    expect(
      isOriginAllowed({ ...base, cookie: 'a=b', origin: 'null', secFetchSite: undefined }),
    ).toBe(false);
  });
});
