/** SEC-ABUSE-01, the staff half of SEC-ABUSE-04, SEC-AUTH-03 (password change) and password reset. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCOUNT_SIGN_IN_LIMIT, AUTH_RATE_LIMITS } from '../../src/platform/auth/index.js';
import { AuthTestEnv, PASSWORD, nextIp, type Actor } from '../support/auth.js';

const env = new AuthTestEnv();
let owner: Actor & { businessId: string };

const signIn = (email: string, password: string, ip: string) =>
  env.call('POST', '/api/v1/auth/sign-in/email', { body: { email, password }, ip });

beforeAll(async () => {
  await env.start('multi');
  owner = await env.createOwner('owner@abuse.test', 'Abuse shop');
  await env.join(owner, 'victim@abuse.test', 'staff', owner.businessId);
  await env.join(owner, 'mover@abuse.test', 'staff', owner.businessId);
}, 120_000);

afterAll(async () => {
  await env.stop();
});

describe('SEC-ABUSE-04 no account enumeration on sign-in', () => {
  it('answers a wrong password and an unknown account the same way', async () => {
    const wrong = await signIn('victim@abuse.test', 'wrong password 1', nextIp());
    const unknown = await signIn('nobody@abuse.test', 'wrong password 1', nextIp());
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
  });
});

describe('SEC-ABUSE-01 sign-in throttling', () => {
  it('limits one account across many IPs, without revealing whether it exists', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < ACCOUNT_SIGN_IN_LIMIT.account.max; i += 1) {
      statuses.push((await signIn('victim@abuse.test', 'wrong password 1', nextIp())).status);
    }
    // Two attempts above were made by the enumeration test and by setup's sign-in.
    expect(statuses.filter((s) => s === 429).length).toBeGreaterThan(0);
    const blocked = await signIn('victim@abuse.test', PASSWORD, nextIp());
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    for (let i = 0; i <= ACCOUNT_SIGN_IN_LIMIT.account.max; i += 1) {
      await signIn('ghost@abuse.test', 'wrong password 1', nextIp());
    }
    const ghost = await signIn('ghost@abuse.test', 'wrong password 1', nextIp());
    expect(ghost.status).toBe(429);
    expect(ghost.body).toEqual(blocked.body);
    // The counter stores a hash, never the address.
    expect(await env.sql(`select key from app.rate_limit where key like '%abuse.test%'`)).toEqual(
      [],
    );
  });

  it('limits one IP across many accounts, other IPs unaffected', async () => {
    const ip = nextIp();
    const max = AUTH_RATE_LIMITS['/sign-in/email'].max;
    let limited = 0;
    for (let i = 0; i < max + 1; i += 1) {
      const r = await signIn(`spray${i}@abuse.test`, 'wrong password 1', ip);
      if (r.status === 429) limited += 1;
    }
    expect(limited).toBe(1);
    expect((await signIn('owner@abuse.test', PASSWORD, nextIp())).status).toBe(200);
  });
});

describe('SEC-AUTH-03 sessions end on password change and reset', () => {
  it('a password change revokes every other session, even if the client asks to keep them', async () => {
    const laptop = await env.signIn('mover@abuse.test');
    const phone = await env.signIn('mover@abuse.test');
    const r = await env.call('POST', '/api/v1/auth/change-password', {
      cookie: laptop.cookie,
      body: {
        currentPassword: PASSWORD,
        newPassword: 'a brand new passphrase 2',
        revokeOtherSessions: false,
      },
    });
    expect(r.status).toBe(200);
    expect((await env.call('GET', '/api/v1/admin/me', { cookie: phone.cookie })).status).toBe(401);
    expect(
      (await env.call('GET', '/api/v1/admin/me', { bearer: phone.token, origin: null })).status,
    ).toBe(401);
  });

  it('SEC-ABUSE-05 a reset link works once, within an hour, and signs every session out', async () => {
    const session = await env.signIn('owner@abuse.test');
    const req = await env.call('POST', '/api/v1/auth/request-password-reset', {
      body: { email: 'owner@abuse.test', redirectTo: `${env.config.adminOrigin}/reset-password` },
    });
    expect(req.status).toBe(200);
    const url = env.mailer.last('reset-password', 'owner@abuse.test')!.url;
    const [row] = await env.sql<{ minutes: number }>(
      `select round(extract(epoch from expires_at - now()) / 60)::int as minutes
         from app.verification where identifier like 'reset-password:%' order by created_at desc limit 1`,
    );
    expect(row!.minutes).toBeLessThanOrEqual(60);
    expect((await env.setPassword(url, 'reset passphrase 3333')).status).toBe(200);
    expect((await env.call('GET', '/api/v1/admin/me', { cookie: session.cookie })).status).toBe(
      401,
    );
    const again = await env.setPassword(url, 'another passphrase 44').catch((e: Error) => e);
    expect(again instanceof Error || again.status >= 400).toBe(true);
    expect((await signIn('owner@abuse.test', 'reset passphrase 3333', nextIp())).status).toBe(200);
  });

  it('refuses a password shorter than 10 characters', async () => {
    const r = await env.call('POST', '/api/v1/auth/sign-up/email', {
      body: { email: 'short@abuse.test', password: 'short1', name: 'S' },
    });
    expect(r.status).toBe(400);
  });

  it('does not tell a sign-up for an existing address apart from a new one', async () => {
    const existing = await env.call('POST', '/api/v1/auth/sign-up/email', {
      body: { email: 'victim@abuse.test', password: PASSWORD, name: 'Again' },
    });
    const fresh = await env.call('POST', '/api/v1/auth/sign-up/email', {
      body: { email: 'fresh@abuse.test', password: PASSWORD, name: 'Fresh' },
    });
    expect(existing.status).toBe(fresh.status);
    expect(Object.keys(existing.body).sort()).toEqual(Object.keys(fresh.body).sort());
  });
});
