/**
 * Regression tests for docs/security/review-phase2.md: M2 (reset tokens in logs), M4 (a long
 * category name), L2 (NUL bytes and out-of-range cursors) and L3 (no query timeout).
 */
import { Logger } from '@nestjs/common';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PG_POOL } from '../../src/platform/db/index.js';
import { JsonLogger, redactText } from '../../src/platform/logging/index.js';
import { AuthTestEnv, type Actor } from '../support/auth.js';
import { api, must } from '../support/catalog.js';

const env = new AuthTestEnv();
let owner: Actor & { businessId: string };
const STORE_PATH = '/api/v1/store/storefront';

beforeAll(async () => {
  await env.start('single');
  owner = await env.createOwner('owner@platform.test', 'Platform shop');
  await env.sql(
    `insert into app.tenant_domain (tenant_id, host, verified_at)
     values ($1, 'shop.test.example', now()) on conflict do nothing`,
    [owner.businessId],
  );
}, 120_000);

afterAll(async () => {
  await env.stop();
});

describe('M2 reset tokens stay out of the logs', () => {
  it('redacts the token in the path of the emailed link', async () => {
    const lines: string[] = [];
    Logger.overrideLogger(new JsonLogger({ write: (line) => lines.push(line) }));
    try {
      await env.call('POST', '/api/v1/auth/request-password-reset', {
        body: {
          email: 'owner@platform.test',
          redirectTo: `${env.config.adminOrigin}/reset-password`,
        },
      });
      const url = env.mailer.last('reset-password', 'owner@platform.test')!.url;
      const token = new URL(url).pathname.split('/').at(-1)!;
      expect(token.length).toBeGreaterThan(10);
      expect((await env.follow(url)).status).toBe(302);
      await expect.poll(() => lines.join('')).toContain('/api/v1/auth/reset-password/[REDACTED]');
      expect(lines.join('')).not.toContain(token);
    } finally {
      Logger.overrideLogger(false);
    }
    expect(redactText('GET /api/v1/auth/reset-password/abc123XYZ -> 500')).toBe(
      'GET /api/v1/auth/reset-password/[REDACTED] -> 500',
    );
  });
});

describe('M4 a long category name does not take the shop down', () => {
  it('serves the storefront with a 120-character category, its label cut to fit', async () => {
    // 58 characters then an emoji across the cut: it must not be split in half.
    const name = `${'N'.repeat(58)}${'\u{1F9F6}'.repeat(31)}`;
    expect(name.length).toBe(120);
    must(await api(env, owner, 'POST', '/categories', { name, published: true }), 201);
    const r = await env.call('GET', STORE_PATH, { host: 'shop.test.example', origin: null });
    expect(r.status).toBe(200);
    const [link] = r.body.categories as { label: string }[];
    expect(link!.label.length).toBeLessThanOrEqual(60);
    expect(link!.label.startsWith('N'.repeat(58))).toBe(true);
    expect(link!.label.isWellFormed()).toBe(true);
  });
});

describe('L2 bad input is a 4xx, not a database error', () => {
  const cursor = (s: string, k: unknown) =>
    Buffer.from(JSON.stringify({ v: 1, s, k })).toString('base64url');
  const id = '01890000-0000-7000-8000-000000000000';

  it('refuses NUL bytes in query strings and bodies', async () => {
    for (const r of [
      await api(env, owner, 'GET', '/products?q=%00'),
      await api(env, owner, 'GET', '/categories?q=a%00b'),
      await api(env, owner, 'POST', '/categories', { name: 'a\u0000b' }),
      await api(env, owner, 'POST', '/products', {
        title: 'ok',
        variants: [{ price: { amount: 1, currency: 'NPR' }, sku: 'a\u0000' }],
      }),
    ]) {
      expect(r.status).toBe(422);
      expect(r.body.code).toBe('VALIDATION_FAILED');
    }
  });

  it('refuses NUL bytes on the Better Auth routes', async () => {
    for (const [path, body] of [
      ['/api/v1/auth/sign-in/email', { email: 'a\u0000@platform.test', password: 'whatever-10' }],
      [
        '/api/v1/auth/organization/update',
        { data: { name: 'a\u0000b' }, organizationId: owner.businessId },
      ],
    ] as const) {
      const r = await env.call('POST', path, { cookie: owner.cookie, body });
      expect(r.status).toBe(400);
    }
  });

  it('SEC-INPUT-02 refuses cursors whose values the database cannot hold', async () => {
    for (const path of [
      `/categories?cursor=${cursor('admin.categories.position', [9007199254740, id])}`,
      `/categories?sort=name&cursor=${cursor('admin.categories.name', ['a\u0000', id])}`,
      `/products?sort=title&cursor=${cursor('admin.products.title', ['\u0000', id])}`,
      `/inventory?cursor=${cursor('admin.inventory', [id, 9007199254740, id])}`,
    ]) {
      const r = await api(env, owner, 'GET', path);
      expect([path, r.status, r.body.code]).toEqual([path, 422, 'INVALID_CURSOR']);
    }
  });
});

describe('L3 queries have a time limit', () => {
  it('sets statement_timeout on every api connection', async () => {
    const pool = env.app.get<pg.Pool>(PG_POOL);
    const { rows } = await pool.query<{ statement_timeout: string }>('show statement_timeout');
    expect(rows[0]!.statement_timeout).toBe('10s');
  });
});
