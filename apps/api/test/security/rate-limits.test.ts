/** SEC-ABUSE-07 and SEC-ABUSE-08: the general `/admin` and `/store` limits. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuthTestEnv, type Actor } from '../support/auth.js';

const LIMIT = 10;
const env = new AuthTestEnv();
let owner: Actor & { businessId: string };
let other: Actor & { businessId: string };

beforeAll(async () => {
  await env.start('multi', [], {
    config: { rateLimits: { storePerMinute: LIMIT, adminPerMinute: LIMIT } },
  });
  owner = await env.createOwner('owner@limits.test', 'Limits shop');
  other = await env.createOwner('owner@other-limits.test', 'Other limits shop');
}, 120_000);

afterAll(async () => {
  await env.stop();
});

beforeEach(async () => {
  await env.sql(`delete from app.rate_limit where key like 'api-%'`);
});

const me = (actor: Actor, ip: string) =>
  env.call('GET', '/api/v1/admin/me', { cookie: actor.cookie, ip });

const store = (path: string, ip: string) =>
  env.call('GET', `/api/v1/store/${path}`, { host: 'shop.test.example', ip, origin: null });

describe('SEC-ABUSE-07 /admin is limited per signed-in staff member', () => {
  it('answers 429 with Retry-After, whatever address is used, and only to that member', async () => {
    for (let i = 0; i < LIMIT; i += 1) {
      expect((await me(owner, `10.9.0.${i + 1}`)).status).toBe(200);
    }
    const limited = await me(owner, '10.9.1.1');
    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe('RATE_LIMITED');
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect((await me(other, '10.9.1.1')).status).toBe(200);
  });

  it('does not count requests without a session against anyone', async () => {
    for (let i = 0; i <= LIMIT; i += 1) {
      const r = await env.call('GET', '/api/v1/admin/me', { ip: '10.9.2.1' });
      expect(r.status).toBe(401);
    }
    expect((await me(owner, '10.9.2.1')).status).toBe(200);
  });
});

describe('SEC-ABUSE-08 /store is limited per client address', () => {
  it('answers 429 to that address only', async () => {
    for (let i = 0; i < LIMIT; i += 1) {
      expect((await store('storefront', '10.8.0.1')).status).not.toBe(429);
    }
    const limited = await store('storefront', '10.8.0.1');
    expect(limited.status).toBe(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect((await store('storefront', '10.8.0.2')).status).not.toBe(429);
  });

  it('counts images apart from pages', async () => {
    for (let i = 0; i <= LIMIT; i += 1) await store('storefront', '10.8.0.3');
    const image = await store(`media/${'a'.repeat(32)}/400.webp`, '10.8.0.3');
    expect(image.status).not.toBe(429);
  });

  it('stores no client address', async () => {
    await store('storefront', '10.8.0.4');
    expect(await env.sql(`select key from app.rate_limit where key like '%10.8.%'`)).toEqual([]);
  });
});
