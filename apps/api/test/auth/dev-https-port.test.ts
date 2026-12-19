/**
 * Local development behind the dev proxy on an alternative HTTPS port (PUBLIC_HTTPS_PORT): the
 * trusted origin, the CSRF checks and the emailed links all carry the port, and nothing else is
 * trusted. Without the setting the same checks use the bare origin (staff-auth.test.ts).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/platform/config/index.js';
import { isOriginAllowed } from '../../src/platform/http/index.js';
import { AuthTestEnv, PASSWORD, nextIp, type Actor } from '../support/auth.js';

const ORIGIN = 'https://app.localhost:8443';
const env = new AuthTestEnv();
let owner: Actor & { businessId: string };

beforeAll(async () => {
  const config = loadConfig({
    NODE_ENV: 'development',
    DATABASE_URL: 'postgres://unused:unused@127.0.0.1:1/unused',
    ADMIN_HOST: 'app.localhost',
    STORE_HOST: 'shop.localhost',
    PUBLIC_HTTPS_PORT: '8443',
    BETTER_AUTH_SECRET: 'test-only-secret-test-only-secret-0123456789',
    DEPLOYMENT_MODE: 'single',
  });
  await env.start('single', undefined, {
    config: {
      adminHost: config.adminHost,
      storeHost: config.storeHost,
      adminOrigin: config.adminOrigin,
      publicHttpsPort: config.publicHttpsPort,
    },
  });
  owner = await env.createOwner('owner@port.test', 'Port shop');
}, 120_000);

afterAll(async () => {
  await env.stop();
});

describe('dashboard on https://app.localhost:8443', () => {
  it('derives the origin with the port and keeps the host without it', () => {
    expect(env.config.adminOrigin).toBe(ORIGIN);
    expect(env.config.adminHost).toBe('app.localhost');
  });

  it('the Origin guard accepts the port origin and refuses other ports and origins', () => {
    const base = { method: 'POST', cookie: 'a=b', secFetchSite: undefined };
    const allowed = (origin: string) =>
      isOriginAllowed({ ...base, origin, allowedOrigin: env.config.adminOrigin });
    expect(allowed(ORIGIN)).toBe(true);
    expect(allowed('https://app.localhost')).toBe(false);
    expect(allowed('https://app.localhost:443')).toBe(false);
    expect(allowed('https://app.localhost:9443')).toBe(false);
    expect(allowed('http://app.localhost:8443')).toBe(false);
    expect(allowed('https://shop.localhost:8443')).toBe(false);
  });

  it('Better Auth accepts a cookie POST from the port origin and refuses other ports', async () => {
    const path = '/api/v1/auth/sign-out';
    for (const origin of [
      'https://app.localhost',
      'https://app.localhost:9443',
      'https://shop.localhost:8443',
      'https://evil.test',
    ]) {
      const refused = await env.call('POST', path, { cookie: owner.cookie, origin, body: {} });
      expect(refused.status, origin).toBe(403);
    }
    const guard = '/api/v1/admin/__test/orders/42/refund';
    const bad = await env.call('POST', guard, {
      cookie: owner.cookie,
      origin: 'https://app.localhost',
      body: {},
    });
    expect(bad.status).toBe(403);
    expect(bad.body.code).toBe('ORIGIN_NOT_ALLOWED');
    const ok = await env.call('POST', guard, { cookie: owner.cookie, origin: ORIGIN, body: {} });
    expect(ok.status).toBe(201);
    const out = await env.call('POST', path, { cookie: owner.cookie, origin: ORIGIN, body: {} });
    expect(out.status).toBe(200);
  });

  it('the handler still answers by host name only: the port in the Host header is ignored', async () => {
    const ok = await env.call('POST', '/api/v1/auth/sign-in/email', {
      host: 'app.localhost:8443',
      body: { email: 'owner@port.test', password: PASSWORD },
      ip: nextIp(),
    });
    expect(ok.status).toBe(200);
    const store = await env.call('POST', '/api/v1/auth/sign-in/email', {
      host: 'shop.localhost:8443',
      body: { email: 'owner@port.test', password: PASSWORD },
      ip: nextIp(),
    });
    expect(store.status).toBe(404);
    expect(store.setCookies).toEqual([]);
  });

  it('emailed links carry the port: set-password, invitation and password reset', async () => {
    const first = env.mailer.last('reset-password', 'owner@port.test');
    expect(first?.url).toBeDefined();
    expect(first!.url.startsWith(`${ORIGIN}/api/v1/auth/reset-password/`)).toBe(true);
    expect(new URL(first!.url).searchParams.get('callbackURL')).toBe(
      `${ORIGIN}/admin/reset-password`,
    );

    // The earlier test signed the first session out; a new one is still active in this business.
    const again = await env.signIn('owner@port.test');
    await env.call('POST', '/api/v1/auth/organization/set-active', {
      cookie: again.cookie,
      body: { organizationId: owner.businessId },
    });
    const inv = await env.invite(again, 'mate@port.test', 'manager', owner.businessId);
    expect(inv.status).toBe(200);
    const mail = env.mailer.last('invitation', 'mate@port.test');
    expect(mail?.url).toBe(`${ORIGIN}/admin/accept-invitation/${inv.body.id}`);

    await env.call('POST', '/api/v1/auth/request-password-reset', {
      body: { email: 'owner@port.test', redirectTo: `${ORIGIN}/reset-password` },
      ip: nextIp(),
    });
    const reset = env.mailer.last('reset-password', 'owner@port.test');
    expect(reset!.url.startsWith(`${ORIGIN}/api/v1/auth/reset-password/`)).toBe(true);
  });

  it('refuses a redirectTo on another port', async () => {
    const r = await env.call('POST', '/api/v1/auth/request-password-reset', {
      body: { email: 'owner@port.test', redirectTo: 'https://app.localhost:9443/reset-password' },
      ip: nextIp(),
    });
    expect(r.status).toBeGreaterThanOrEqual(400);
  });
});
