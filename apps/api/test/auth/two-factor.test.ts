/** Optional TOTP two-factor sign-in for staff: setup, challenge, recovery codes, limits, reset. */
import { createDb } from '@storeforge/db';
import { createHmac } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  STAFF_TWO_FACTOR_COOKIE,
  StaffStore,
  TWO_FACTOR_LOCKOUT,
  resetTwoFactor,
} from '../../src/platform/auth/index.js';
import { PG_POOL } from '../../src/platform/db/index.js';
import { AuthTestEnv, PASSWORD, nextIp, sessionCookie, type Actor } from '../support/auth.js';

const env = new AuthTestEnv();
let owner: Actor & { businessId: string };
let other: Actor & { businessId: string };

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** RFC 6238 (SHA-1, 30 s, 6 digits), written here so the test does not trust the library's. */
function totp(uri: string, at = Date.now()): string {
  const secret = new URL(uri).searchParams.get('secret')!;
  let bits = '';
  for (const c of secret.replace(/=+$/, '')) bits += BASE32.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const hmac = createHmac('sha1', key).update(counter).digest();
  const offset = hmac[hmac.length - 1]! & 0xf;
  return String((hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** A code that is certainly not valid right now. */
function wrongCode(uri: string): string {
  const near = new Set([-30_000, 0, 30_000].map((d) => totp(uri, Date.now() + d)));
  let n = 0;
  while (near.has(String(n).padStart(6, '0'))) n += 1;
  return String(n).padStart(6, '0');
}

const post = (path: string, body: unknown, cookie?: string, ip = nextIp()) =>
  env.call('POST', `/api/v1/auth${path}`, { body, ip, ...(cookie ? { cookie } : {}) });

const me = (cookie: string) => env.call('GET', '/api/v1/admin/me', { cookie });

const challengeCookie = (setCookies: string[]) =>
  setCookies
    .find((c) => c.startsWith(`${STAFF_TWO_FACTOR_COOKIE}=`) && !/max-age=0/i.test(c))
    ?.split(';')[0];

/** Password step only: returns the pending challenge's cookie. */
async function startSignIn(email: string): Promise<string> {
  const r = await post('/sign-in/email', { email, password: PASSWORD });
  expect(r.status).toBe(200);
  expect(r.body).toMatchObject({ twoFactorRedirect: true });
  return challengeCookie(r.setCookies)!;
}

async function enable(actor: Actor): Promise<{ uri: string; codes: string[]; cookie: string }> {
  const r = await post('/two-factor/enable', { password: PASSWORD }, actor.cookie);
  expect(r.status).toBe(200);
  const uri = r.body.totpURI as string;
  const v = await post('/two-factor/verify-totp', { code: totp(uri) }, actor.cookie);
  expect(v.status).toBe(200);
  return { uri, codes: r.body.backupCodes as string[], cookie: sessionCookie(v.setCookies)! };
}

const actions = async (userId: string, tenantId: string) =>
  (
    await env.sql<{ action: string }>(
      `select action from app.audit_log
        where entity_id = $1 and tenant_id = $2 and action like 'staff.two_factor%'
        order by created_at, id`,
      [userId, tenantId],
    )
  ).map((r) => r.action);

beforeAll(async () => {
  await env.start('multi');
  owner = await env.createOwner('owner@totp.test', 'Totp shop');
  other = await env.createOwner('owner@other-totp.test', 'Other totp shop');
}, 120_000);

afterAll(async () => {
  await env.stop();
});

describe('staff two-factor sign-in', () => {
  it('needs a session and the password to turn on, and is off until a code is confirmed', async () => {
    const actor = await env.join(owner, 'setup@totp.test', 'staff', owner.businessId);
    expect((await post('/two-factor/enable', { password: PASSWORD })).status).toBe(401);
    expect(
      (await post('/two-factor/enable', { password: 'wrong password 1' }, actor.cookie)).status,
    ).toBe(400);
    const r = await post('/two-factor/enable', { password: PASSWORD }, actor.cookie);
    expect(r.status).toBe(200);
    expect(r.body.backupCodes).toHaveLength(10);
    // Not confirmed yet: signing in still needs the password only.
    const again = await env.signIn('setup@totp.test');
    expect((await me(again.cookie)).status).toBe(200);
    // Secrets and recovery codes are stored encrypted.
    const [row] = await env.sql<{ secret: string; backup_codes: string; verified: boolean }>(
      `select secret, backup_codes, verified from app.two_factor where user_id = $1`,
      [actor.userId],
    );
    expect(row!.verified).toBe(false);
    const secret = new URL(r.body.totpURI as string).searchParams.get('secret')!;
    expect(row!.secret).not.toContain(secret);
    expect(row!.backup_codes).not.toContain((r.body.backupCodes as string[])[0]);
    const bad = await post(
      '/two-factor/verify-totp',
      { code: wrongCode(r.body.totpURI as string) },
      actor.cookie,
    );
    expect(bad.status).toBe(401);
    expect(await actions(actor.userId, owner.businessId)).toEqual(['staff.two_factor_failed']);
  });

  it('asks for a code at sign-in and gives no session before it', async () => {
    const actor = await env.join(owner, 'login@totp.test', 'manager', owner.businessId);
    const oldSession = await env.signIn('login@totp.test');
    const { uri } = await enable(actor);
    // Turning it on ends the sessions opened with the password alone.
    expect((await me(oldSession.cookie)).status).toBe(401);

    const first = await post('/sign-in/email', { email: 'login@totp.test', password: PASSWORD });
    expect(first.body).toEqual({ twoFactorRedirect: true, twoFactorMethods: ['totp'] });
    const pending = challengeCookie(first.setCookies)!;
    expect(pending).toBeTruthy();
    // Neither the cookies nor a bearer token from the password step open anything.
    const cookies = first.setCookies.map((c) => c.split(';')[0]).join('; ');
    expect((await me(cookies)).status).toBe(401);
    const bearer = first.headers['set-auth-token'];
    if (bearer) {
      const r = await env.call('GET', '/api/v1/admin/me', {
        bearer: String(bearer),
        origin: null,
      });
      expect(r.status).toBe(401);
    }

    const wrong = await post('/two-factor/verify-totp', { code: wrongCode(uri) }, pending);
    expect(wrong.status).toBe(401);
    expect(sessionCookie(wrong.setCookies)).toBeUndefined();

    const done = await post(
      '/two-factor/verify-totp',
      { code: totp(uri), trustDevice: true },
      pending,
    );
    expect(done.status).toBe(200);
    expect((await me(sessionCookie(done.setCookies)!)).status).toBe(200);
    expect(done.setCookies.some((c) => /trust_device=[^;]+!/.test(c))).toBe(false);
    // The challenge is single use.
    expect((await post('/two-factor/verify-totp', { code: totp(uri) }, pending)).status).toBe(401);
  });

  it('accepts each recovery code once', async () => {
    const actor = await env.join(owner, 'recover@totp.test', 'staff', owner.businessId);
    const { codes } = await enable(actor);
    const first = await startSignIn('recover@totp.test');
    const ok = await post('/two-factor/verify-backup-code', { code: codes[0] }, first);
    expect(ok.status).toBe(200);
    expect((await me(sessionCookie(ok.setCookies)!)).status).toBe(200);
    const second = await startSignIn('recover@totp.test');
    expect((await post('/two-factor/verify-backup-code', { code: codes[0] }, second)).status).toBe(
      401,
    );
    expect((await post('/two-factor/verify-backup-code', { code: codes[1] }, second)).status).toBe(
      200,
    );
    expect(await actions(actor.userId, owner.businessId)).toContain(
      'staff.two_factor_recovery_code_used',
    );
  });

  it('replaces recovery codes and turns off only with the password', async () => {
    const actor = await env.join(owner, 'manage@totp.test', 'staff', owner.businessId);
    const { codes, cookie } = await enable(actor);
    expect((await post('/two-factor/disable', { password: 'no' }, cookie)).status).toBe(400);
    const fresh = await post('/two-factor/generate-backup-codes', { password: PASSWORD }, cookie);
    expect(fresh.status).toBe(200);
    const pending = await startSignIn('manage@totp.test');
    expect((await post('/two-factor/verify-backup-code', { code: codes[0] }, pending)).status).toBe(
      401,
    );
    const off = await post('/two-factor/disable', { password: PASSWORD }, cookie);
    expect(off.status).toBe(200);
    expect((await me((await env.signIn('manage@totp.test')).cookie)).status).toBe(200);
    expect(await actions(actor.userId, owner.businessId)).toEqual(
      expect.arrayContaining([
        'staff.two_factor_enabled',
        'staff.two_factor_recovery_codes_regenerated',
        'staff.two_factor_disabled',
      ]),
    );
  });

  it('ends a challenge after five wrong codes and locks the second step after ten', async () => {
    const actor = await env.join(owner, 'guess@totp.test', 'staff', owner.businessId);
    const { uri } = await enable(actor);
    let pending = await startSignIn('guess@totp.test');
    for (let i = 0; i < 5; i += 1) {
      const r = await post('/two-factor/verify-totp', { code: wrongCode(uri) }, pending);
      expect(r.status).toBe(401);
    }
    expect((await post('/two-factor/verify-totp', { code: totp(uri) }, pending)).status).toBe(400);
    pending = await startSignIn('guess@totp.test');
    for (let i = 5; i < TWO_FACTOR_LOCKOUT.maxFailedAttempts; i += 1) {
      await post('/two-factor/verify-totp', { code: wrongCode(uri) }, pending);
    }
    pending = await startSignIn('guess@totp.test');
    const locked = await post('/two-factor/verify-totp', { code: totp(uri) }, pending);
    expect(locked.status).toBe(429);
    expect(await actions(actor.userId, owner.businessId)).toContain('staff.two_factor_locked');
  });

  it('limits code tries per client address', async () => {
    const ip = nextIp();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      statuses.push(
        (await post('/two-factor/verify-backup-code', { code: 'aaaaa-aaaaa' }, undefined, ip))
          .status,
      );
    }
    expect(statuses.at(-1)).toBe(429);
    expect(statuses.slice(0, 10)).not.toContain(429);
  });

  it('records nothing in a business the account does not belong to', async () => {
    const actor = await env.join(owner, 'tenant@totp.test', 'staff', owner.businessId);
    await enable(actor);
    expect(await actions(actor.userId, owner.businessId)).toEqual(['staff.two_factor_enabled']);
    expect(await actions(actor.userId, other.businessId)).toEqual([]);
  });

  it('has no route for one member to touch another member’s second step', async () => {
    const staff = await env.join(owner, 'target@totp.test', 'staff', owner.businessId);
    await enable(staff);
    // The owner's disable only ever acts on the owner's own account.
    await post('/two-factor/disable', { password: PASSWORD, userId: staff.userId }, owner.cookie);
    const [row] = await env.sql<{ two_factor_enabled: boolean }>(
      `select two_factor_enabled from app."user" where id = $1`,
      [staff.userId],
    );
    expect(row!.two_factor_enabled).toBe(true);
  });

  it('lets the operator reset a locked-out owner', async () => {
    const { uri, cookie } = await enable(other);
    const pending = await startSignIn('owner@other-totp.test');
    const pool = env.app.get<pg.Pool>(PG_POOL);
    const db = createDb(pool);
    const store = new StaffStore(db, pool);
    expect(await resetTwoFactor(db, store, 'nobody@other-totp.test')).toBe(false);
    expect(await resetTwoFactor(db, store, ' Owner@Other-Totp.test ')).toBe(true);
    expect((await me(cookie)).status).toBe(401);
    expect((await post('/two-factor/verify-totp', { code: totp(uri) }, pending)).status).toBe(401);
    expect((await me((await env.signIn('owner@other-totp.test')).cookie)).status).toBe(200);
    expect(await actions(other.userId, other.businessId)).toContain('staff.two_factor_reset');
    expect(await actions(other.userId, owner.businessId)).toEqual([]);
  });
});

describe('two-factor required for the whole business', () => {
  let boss: Actor & { businessId: string };
  let sibling: Actor & { businessId: string };
  const put = (cookie: string, on: boolean) =>
    env.call('PUT', '/api/v1/admin/settings/security', { cookie, body: { requireTwoFactor: on } });
  const products = (cookie: string) => env.call('GET', '/api/v1/admin/orders', { cookie });
  const audited = async (tenantId: string) =>
    env.sql<{ data: { requireTwoFactor: boolean } }>(
      `select data from app.audit_log where tenant_id = $1 and action = 'settings.require_two_factor' order by created_at, id`,
      [tenantId],
    );

  beforeAll(async () => {
    boss = await env.createOwner('boss@required-totp.test', 'Required shop');
    sibling = await env.createOwner('boss@sibling-totp.test', 'Sibling shop');
  }, 60_000);

  it('is refused for the owner until the owner has two-factor, and for anyone but the owner', async () => {
    const admin = await env.join(boss, 'admin@required-totp.test', 'admin', boss.businessId);
    const r = await put(boss.cookie, true);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('OWNER_NEEDS_TWO_FACTOR');
    const second = await enable(admin);
    expect((await put(second.cookie, true)).status).toBe(403);
    expect(await audited(boss.businessId)).toEqual([]);
  });

  it('locks members without it down to setting it up, and the owner can always get in', async () => {
    const staff = await env.join(boss, 'plain@required-totp.test', 'staff', boss.businessId);
    const manager = await env.join(boss, 'mgr@required-totp.test', 'manager', boss.businessId);
    expect((await products(staff.cookie)).status).toBe(200);
    const on = await enable(boss);
    expect((await put(on.cookie, true)).status).toBe(200);
    expect(
      (await env.call('GET', '/api/v1/admin/settings/security', { cookie: on.cookie })).body,
    ).toEqual({
      requireTwoFactor: true,
    });
    expect((await audited(boss.businessId)).map((a) => a.data)).toEqual([
      { requireTwoFactor: true },
    ]);

    // A session that already exists is stopped at its next call, with a code the dashboard reads.
    const blocked = await products(staff.cookie);
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('TWO_FACTOR_REQUIRED');
    const info = await me(staff.cookie);
    expect(info.status).toBe(200);
    expect(info.body.twoFactor).toEqual({ enabled: false, required: true });
    // Setting it up is still possible, and then everything is open again.
    const done = await enable(manager);
    expect((await products(done.cookie)).status).toBe(200);
    expect((await me(done.cookie)).body.twoFactor).toEqual({ enabled: true, required: true });
    expect((await products(on.cookie)).status).toBe(200);

    // Another business is untouched.
    expect((await me(sibling.cookie)).body.twoFactor).toEqual({ enabled: false, required: false });
    expect((await products(sibling.cookie)).status).toBe(200);

    // Switching it off is the owner's, audited, and frees the others.
    expect((await put(on.cookie, false)).status).toBe(200);
    expect((await products(staff.cookie)).status).toBe(200);
    expect((await audited(boss.businessId)).map((a) => a.data)).toEqual([
      { requireTwoFactor: true },
      { requireTwoFactor: false },
    ]);
  });

  it('lets an owner whose two-factor the operator reset enrol again', async () => {
    const pool = env.app.get<pg.Pool>(PG_POOL);
    const db = createDb(pool);
    const reset = async () =>
      expect(await resetTwoFactor(db, new StaffStore(db, pool), 'boss@required-totp.test')).toBe(
        true,
      );
    await reset();
    const first = await env.signIn('boss@required-totp.test');
    const own = await enable({ ...boss, cookie: first.cookie } as Actor);
    expect((await put(own.cookie, true)).status).toBe(200);
    await reset();
    const back = await env.signIn('boss@required-totp.test');
    expect((await products(back.cookie)).body.code).toBe('TWO_FACTOR_REQUIRED');
    const again = await enable({ ...boss, cookie: back.cookie } as Actor);
    expect((await put(again.cookie, false)).status).toBe(200);
  });
});
