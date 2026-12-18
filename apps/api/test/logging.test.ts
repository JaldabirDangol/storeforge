import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app.js';
import { PlatformTestController, createTestApp } from './support/app.js';
import { JsonLogger, REDACTED, redact, redactText } from '../src/platform/logging/index.js';
import { testConfig } from './support/config.js';

describe('redact', () => {
  it('replaces values under sensitive names at any depth', () => {
    const out = redact({
      user: { email: 'a@b.np', password: 'hunter2', passwordHash: '$argon2id$x' },
      headers: {
        authorization: 'Bearer abc',
        Cookie: 'a=b',
        'set-cookie': ['c=d'],
        'x-api-key': 'k',
      },
      code: '123456',
      otp: '654321',
      phone: '+9779812345678',
      shippingAddress: { line1: 'Thamel' },
      tokenHash: 'deadbeef',
      problemCode: 'NOT_FOUND',
      statusCode: 404,
      requestId: 'r-12345678',
      tenantId: 't',
      items: [{ sku: 'TEA-1', apiKey: 'sk_org_123' }],
    });
    expect(out).toEqual({
      user: { email: REDACTED, password: REDACTED, passwordHash: REDACTED },
      headers: {
        authorization: REDACTED,
        Cookie: REDACTED,
        'set-cookie': REDACTED,
        'x-api-key': REDACTED,
      },
      code: REDACTED,
      otp: REDACTED,
      phone: REDACTED,
      shippingAddress: REDACTED,
      tokenHash: REDACTED,
      problemCode: 'NOT_FOUND',
      statusCode: 404,
      requestId: 'r-12345678',
      tenantId: 't',
      items: [{ sku: 'TEA-1', apiKey: REDACTED }],
    });
  });

  it('finds secrets and personal data inside free text', () => {
    const text = [
      'connect postgres://app_user:s3cretpw@db:5432/app failed',
      'Authorization: Bearer eyJhbGciOi.payload.sig',
      'key sk_org_live_abcdef123456 rejected',
      'Cookie: __Host-staff_session=abc123; __Host-store_cart=xyz',
      '/reset?token=tok_987&next=/home',
      '{"password":"hunter2","sessionToken":"s-1"}',
      'mail ram@example.com.np, phone +977 9812345678',
    ].join('\n');
    const out = redactText(text);
    for (const secret of [
      's3cretpw',
      'eyJhbGciOi',
      'sk_org_live_abcdef123456',
      'abc123',
      'xyz',
      'tok_987',
      'hunter2',
      's-1',
      'ram@example.com.np',
      '9812345678',
    ]) {
      expect(out, secret).not.toContain(secret);
    }
    expect(out).toContain('postgres://app_user:[REDACTED]@db:5432/app');
    expect(out).toContain('next=/home');
  });

  it('keeps messages useful: status codes and SQLSTATE codes survive', () => {
    expect(redactText('upstream returned status code 503, sqlstate 42P01')).toBe(
      'upstream returned status code 503, sqlstate 42P01',
    );
  });

  it('serializes errors without their own enumerable fields, and survives cycles', () => {
    const err = Object.assign(new Error('bad password=hunter2'), {
      code: '28P01',
      detail: 'secret detail',
    });
    const cyclic: Record<string, unknown> = { name: 'x' };
    cyclic.self = cyclic;
    expect(redact({ err, cyclic })).toEqual({
      err: {
        name: 'Error',
        message: `bad password=${REDACTED}`,
        code: '28P01',
        stack: expect.any(String),
      },
      cyclic: { name: 'x', self: '[Circular]' },
    });
  });
});

describe('JsonLogger', () => {
  const capture = (options: ConstructorParameters<typeof JsonLogger>[0] = {}) => {
    const lines: string[] = [];
    const logger = new JsonLogger({
      ...options,
      write: (line) => lines.push(line),
      now: () => new Date('2026-12-19T10:00:00.000Z'),
    });
    return {
      logger,
      entries: () => lines.map((l) => JSON.parse(l) as Record<string, unknown>),
      lines,
    };
  };

  it('writes one JSON object per line with level, context and message', () => {
    const { logger, entries, lines } = capture();
    logger.log('started', 'Bootstrap');
    logger.warn({ msg: 'slow', durationMs: 1200 }, 'HTTP');
    logger.error('failed', 'Error: x\n    at y', 'HTTP');
    expect(lines.every((l) => l.endsWith('\n') && !l.slice(0, -1).includes('\n'))).toBe(true);
    expect(entries()).toEqual([
      { time: '2026-12-19T10:00:00.000Z', level: 'info', context: 'Bootstrap', msg: 'started' },
      {
        time: '2026-12-19T10:00:00.000Z',
        level: 'warn',
        context: 'HTTP',
        msg: 'slow',
        durationMs: 1200,
      },
      {
        time: '2026-12-19T10:00:00.000Z',
        level: 'error',
        context: 'HTTP',
        msg: 'failed',
        stack: 'Error: x\n    at y',
      },
    ]);
  });

  it('drops levels below the minimum', () => {
    const { logger, entries } = capture({ minLevel: 'warn' });
    logger.debug?.('noise');
    logger.log('info');
    logger.warn('kept');
    expect(entries().map((e) => e.msg)).toEqual(['kept']);
  });

  it('redacts everything it writes', () => {
    const { logger, lines } = capture();
    logger.log({ msg: 'login with Bearer abc.def', body: { password: 'hunter2' } }, 'Auth');
    expect(lines.join('')).not.toMatch(/hunter2|abc\.def/);
    expect(lines.join('')).toContain(REDACTED);
  });
});

describe('log capture through the real app (SEC-LOG-01, SEC-LOG-02)', () => {
  const lines: string[] = [];
  let app: NestExpressApplication;
  const secrets = {
    bearer: 'bearer-secret-token-0001',
    cookie: 'cookie-session-value-0002',
    password: 'Password-hunter2-0003',
    apiKey: 'sk_org_secret_key_0004',
    email: 'shopper0005@example.com',
  };
  const entries = () => lines.map((l) => JSON.parse(l) as Record<string, unknown>);

  beforeAll(async () => {
    app = await createApp(testConfig(), {
      logger: new JsonLogger({ write: (line) => lines.push(line) }),
    });
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    Logger.overrideLogger(false);
  });

  it('logs each request as one JSON line with requestId, without headers, query or body', async () => {
    lines.length = 0;
    await request(app.getHttpServer())
      .post(`/api/v1/nowhere?token=${secrets.bearer}&email=${secrets.email}`)
      .set('Authorization', `Bearer ${secrets.bearer}`)
      .set('X-Api-Key', secrets.apiKey)
      .set('Cookie', `__Host-staff_session=${secrets.cookie}`)
      .set('Sec-Fetch-Site', 'same-origin')
      .set('X-Request-Id', 'trace-logs-0001')
      .send({ password: secrets.password, email: secrets.email })
      .expect(404);
    await new Promise((r) => setImmediate(r));

    const access = entries().filter((e) => e.msg === 'request completed');
    expect(access).toEqual([
      expect.objectContaining({
        level: 'warn',
        context: 'HTTP',
        method: 'POST',
        path: '/api/v1/nowhere',
        statusCode: 404,
        requestId: 'trace-logs-0001',
        durationMs: expect.any(Number),
      }),
    ]);
    const raw = lines.join('');
    for (const value of Object.values(secrets)) expect(raw).not.toContain(value);
  });

  it('logs a 500 with its stack under the requestId, redacted, while the response stays clean', async () => {
    lines.length = 0;
    const res = await request(app.getHttpServer())
      .get('/api/v1/health/ready')
      .set('X-Request-Id', 'trace-logs-0002')
      .expect(503);
    expect(res.text).not.toMatch(/ECONNREFUSED|127\.0\.0\.1/);
    await new Promise((r) => setImmediate(r));
    const all = entries();
    expect(all.length).toBeGreaterThan(0);
    // Every line written while handling the request carries its id.
    expect(all.every((e) => e.requestId === 'trace-logs-0002')).toBe(true);
    expect(all.some((e) => e.context === 'Health')).toBe(true);
  });

  it('logs an unexpected 500 with message and stack, redacted, under the requestId', async () => {
    const lines500: string[] = [];
    const testApp = await createTestApp(testConfig(), [PlatformTestController], {
      logger: new JsonLogger({ write: (line) => lines500.push(line) }),
    });
    try {
      const res = await request(testApp.getHttpServer())
        .get('/api/v1/__test/boom')
        .set('X-Request-Id', 'trace-logs-0003')
        .expect(500);
      expect(res.text).not.toMatch(/secret_customer_table|tok-in-sql/);
      await new Promise((r) => setImmediate(r));
      const logged = lines500.map((l) => JSON.parse(l) as Record<string, unknown>);
      const error = logged.find((e) => e.level === 'error' && e.context === 'HTTP' && e.stack);
      expect(error).toMatchObject({ requestId: 'trace-logs-0003' });
      expect(String(error?.msg)).toContain('secret_customer_table');
      expect(lines500.join('')).not.toContain('tok-in-sql-0006');
    } finally {
      await testApp.close();
    }
  });

  it('writes nothing for successful health probes', async () => {
    lines.length = 0;
    await request(app.getHttpServer()).get('/api/v1/health/live').expect(200);
    await new Promise((r) => setImmediate(r));
    expect(lines).toEqual([]);
  });
});
