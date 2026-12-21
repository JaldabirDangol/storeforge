/**
 * Shopper accounts (roadmap task 22; docs/security/authentication.md, Issue 5): the 23 Phase 0
 * checks that do not need a cart or an order, plus the security-tests.md cases for shopper
 * sign-in. Two stores on one install; codes are read from the outbox, as the worker would.
 */
import { createDb, createTenantDb, customer, customerSession, customerToken } from '@storeforge/db';
import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  SHOPPER_SESSION_COOKIE,
  ShopperClock,
  ShopperSignInHooks,
  type VerifiedShopper,
} from '../../src/modules/customers/index.js';
import { OutboxWorker, type MailMessage } from '../../src/platform/mail/index.js';
import { AuthTestEnv, nextIp, type Actor, type CallOptions } from '../support/auth.js';

const env = new AuthTestEnv();
const HOST_A = 'a-shop.test.example';
const HOST_B = 'b-shop.test.example';
let a: Actor & { businessId: string };
let b: Actor & { businessId: string };

let offset = 0;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const advance = (ms: number) => (offset += ms);

const claims: VerifiedShopper[] = [];
let failHook = false;

beforeAll(async () => {
  await env.start('multi', []);
  a = await env.createOwner('owner-a@shopper.test', 'Shop A');
  b = await env.createOwner('owner-b@shopper.test', 'Shop B');
  await env.sql(
    `insert into app.tenant_domain (tenant_id, host, verified_at)
     values ($1, $2, now()), ($3, $4, now())`,
    [a.businessId, HOST_A, b.businessId, HOST_B],
  );
  env.app.get(ShopperClock).now = () => Date.now() + offset;
  env.app.get(ShopperSignInHooks).register(async (_tx, shopper) => {
    if (failHook) throw new Error('claiming failed');
    claims.push(shopper);
  });
}, 120_000);

afterAll(async () => {
  await env.stop();
});

beforeEach(() => {
  failHook = false;
});

/** A browser call to a store: same origin, its own client address unless given. */
function store(method: string, path: string, host = HOST_A, o: CallOptions = {}) {
  return env.call(method, `/api/v1/store${path}`, { host, origin: `https://${host}`, ...o });
}

const askCode = (email: string, host = HOST_A, ip = nextIp()) =>
  store('POST', '/auth/code', host, { body: { email }, ip });

const verify = (email: string, code: string, host = HOST_A, o: CallOptions = {}) =>
  store('POST', '/auth/verify', host, { body: { email, code }, ...o });

/** The newest code queued for the address, or undefined. */
async function mailedCode(email: string): Promise<string | undefined> {
  const rows = await env.sql<{ code: string }>(
    `select payload->>'code' as code from app.outbox
      where kind = 'shopper-code' and payload->>'to' = $1 order by id desc limit 1`,
    [email.toLowerCase()],
  );
  return rows[0]?.code;
}

async function freshCode(email: string, host = HOST_A): Promise<string> {
  const r = await askCode(email, host);
  expect(r.status).toBe(202);
  return (await mailedCode(email))!;
}

const wrong = (code: string) => (code === '000000' ? '000001' : '000000');

const cookieFrom = (setCookies: string[]) =>
  setCookies.find((c) => c.startsWith(`${SHOPPER_SESSION_COOKIE}=`))?.split(';')[0] ?? '';

async function signIn(email: string, host = HOST_A, o: CallOptions = {}) {
  const r = await verify(email, await freshCode(email, host), host, o);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  const cookie = cookieFrom(r.setCookies);
  return { id: r.body.customer.id as string, cookie, token: cookie.split('=')[1]!, result: r };
}

const me = (cookie: string, host = HOST_A) => store('GET', '/me', host, { cookie });

describe('sign-up and sign-in', () => {
  it('SEC-AUTH-05 signs in with a host-only, secure, script-proof session cookie', async () => {
    const { result, cookie } = await signIn('first@shopper.test');
    expect(result.body.token).toBeUndefined();
    expect(result.headers['cache-control']).toBe('no-store');
    expect(result.setCookies).toHaveLength(1);
    expect(result.setCookies[0]).toMatch(
      /^__Host-store_session=[A-Za-z0-9_-]{43}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000$/,
    );
    const r = await me(cookie);
    expect(r.status).toBe(200);
    expect(Object.keys(r.body).sort()).toEqual([
      'createdAt',
      'email',
      'id',
      'name',
      'phone',
      'signInPhone',
      'smsOrderUpdates',
    ]);
    expect(r.body.email).toBe('first@shopper.test');
  });

  it('treats an address in any letter case as one customer', async () => {
    const one = await signIn('Case@Example.test');
    const two = await signIn('case@example.TEST');
    expect(two.id).toBe(one.id);
    const rows = await env.sql(
      `select 1 from app.customer where tenant_id = $1 and lower(email) = 'case@example.test'`,
      [a.businessId],
    );
    expect(rows).toHaveLength(1);
  });

  it('makes the same address at two stores two customers', async () => {
    const atA = await signIn('both@shopper.test', HOST_A);
    const atB = await signIn('both@shopper.test', HOST_B);
    expect(atB.id).not.toBe(atA.id);
  });

  it('gives a native app a bearer token and no cookie', async () => {
    const email = 'native@shopper.test';
    const r = await verify(email, await freshCode(email), HOST_A, {
      origin: null,
      headers: { 'X-Client': 'native' },
    });
    expect(r.status).toBe(200);
    expect(r.setCookies).toEqual([]);
    const got = await store('GET', '/me', HOST_A, { bearer: r.body.token as string });
    expect(got.status).toBe(200);
  });

  it('SEC-AUTHZ-01 refuses /store/me without a shopper session, writing nothing', async () => {
    for (const o of [{}, { cookie: `${SHOPPER_SESSION_COOKIE}=nonsense` }, { bearer: a.token }]) {
      for (const method of ['GET', 'PATCH']) {
        const r = await store(method, '/me', HOST_A, {
          ...o,
          ...(method === 'PATCH' ? { body: { name: 'x' } } : {}),
        });
        expect(r.status).toBe(401);
        expect(r.body.code).toBe('UNAUTHENTICATED');
      }
    }
  });

  it('answers 404 on a host that is not a store', async () => {
    const r = await askCode('x@shopper.test', env.config.adminHost);
    expect(r.status).toBe(404);
  });

  it('validates input and refuses unknown fields', async () => {
    const bad = await store('POST', '/auth/code', HOST_A, { body: { email: 'not-an-email' } });
    expect(bad.status).toBe(422);
    const extra = await store('POST', '/auth/verify', HOST_A, {
      body: { email: 'x@shopper.test', code: '123456', customerId: a.userId },
    });
    expect(extra.status).toBe(422);
  });
});

describe('codes', () => {
  it('SEC-AUTH-06 stores no plain code or token, also after delivery', async () => {
    const email = 'stored@shopper.test';
    const code = await freshCode(email);
    const sent: MailMessage[] = [];
    const pool = new pg.Pool({ connectionString: env.workerUrl, max: 1 });
    try {
      const worker = new OutboxWorker(createDb(pool), {
        send: async (m) => void sent.push(m),
        close: () => undefined,
      });
      while ((await worker.runOnce()) > 0);
    } finally {
      await pool.end();
    }
    const mail = sent.find((m) => m.to === email)!;
    expect(mail.subject).toBe('Your sign-in code for Shop A');
    expect(mail.text).toContain(code);

    const signedIn = await verify(email, code);
    const token = cookieFrom(signedIn.setCookies).split('=')[1]!;
    const tables = ['customer', 'customer_session', 'customer_token', 'outbox', 'audit_log'];
    for (const table of tables) {
      const rows = await env.sql<{ row: string }>(
        `select row_to_json(t)::text as row from app.${table} t`,
      );
      for (const { row } of rows) {
        expect(row).not.toContain(token);
        // Six digits can turn up inside a hash or an id by chance, so look at whole values.
        expect(Object.values(JSON.parse(row) as object)).not.toContain(code);
      }
    }
  });

  it('SEC-AUTH-06 accepts a code once', async () => {
    const email = 'once@shopper.test';
    const code = await freshCode(email);
    expect((await verify(email, code)).status).toBe(200);
    const again = await verify(email, code);
    expect(again.status).toBe(400);
    expect(again.body.code).toBe('INVALID_OR_EXPIRED_CODE');
    expect(again.setCookies).toEqual([]);
  });

  it('SEC-AUTH-06 refuses a code after ten minutes', async () => {
    const email = 'late@shopper.test';
    const code = await freshCode(email);
    advance(10 * MINUTE);
    expect((await verify(email, code)).status).toBe(400);
  });

  it('SEC-AUTH-06 refuses a code that a newer one replaced', async () => {
    const email = 'replaced@shopper.test';
    const first = await freshCode(email);
    let second = await freshCode(email);
    if (second === first) second = await freshCode(email);
    expect((await verify(email, first)).status).toBe(400);
    expect((await verify(email, second)).status).toBe(200);
  });

  it('SEC-AUTH-06 refuses a code of another store', async () => {
    const email = 'other-store@shopper.test';
    const code = await freshCode(email, HOST_A);
    expect((await verify(email, code, HOST_B)).status).toBe(400);
    expect((await verify(email, code, HOST_A)).status).toBe(200);
  });

  it('SEC-ABUSE-03 burns a code after five wrong tries', async () => {
    const email = 'guess@shopper.test';
    const code = await freshCode(email);
    for (let i = 0; i < 5; i += 1) expect((await verify(email, wrong(code))).status).toBe(400);
    expect((await verify(email, code)).status).toBe(400);
    expect(claims.map((c) => c.email)).not.toContain(email);
  });

  it('counts parallel guesses one by one', async () => {
    const email = 'parallel@shopper.test';
    const code = await freshCode(email);
    const results = await Promise.all(Array.from({ length: 8 }, () => verify(email, wrong(code))));
    expect(results.map((r) => r.status)).toEqual(Array(8).fill(400));
    const rows = await env.sql<{ attempts: number }>(
      'select attempts from app.customer_token where email = $1',
      [email],
    );
    expect(rows[0]!.attempts).toBe(5);
  });

  it('SEC-ABUSE-03 allows ten tries an hour per address across codes, then 429 even for the right one', async () => {
    const email = 'budget@shopper.test';
    for (let round = 0; round < 2; round += 1) {
      const code = await freshCode(email);
      for (let i = 0; i < 5; i += 1) await verify(email, wrong(code));
    }
    const code = await freshCode(email);
    const blocked = await verify(email, code);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    // Only this address at this store.
    expect((await signIn('budget@shopper.test', HOST_B)).id).toBeDefined();
    advance(60 * MINUTE);
    expect((await signIn(email)).id).toBeDefined();
  });

  it('gives the tries back after a successful sign-in', async () => {
    const email = 'reset-budget@shopper.test';
    for (let round = 0; round < 3; round += 1) {
      advance(15 * MINUTE);
      const code = await freshCode(email);
      for (let i = 0; i < 4; i += 1) await verify(email, wrong(code));
      expect((await verify(email, code)).status).toBe(200);
    }
  });

  it('SEC-ABUSE-02 sends three codes per address in 15 minutes, with the same answer after', async () => {
    const email = 'flood@shopper.test';
    const answers = [];
    for (let i = 0; i < 4; i += 1) answers.push(await askCode(email));
    expect(answers.map((r) => r.status)).toEqual([202, 202, 202, 202]);
    expect(answers[3]!.body).toEqual(answers[0]!.body);
    const count = async () =>
      (await env.sql(`select 1 from app.outbox where payload->>'to' = $1`, [email])).length;
    expect(await count()).toBe(3);
    advance(15 * MINUTE);
    await askCode(email);
    expect(await count()).toBe(4);
  });

  it('SEC-ABUSE-02 answers the eleventh code request from one IP in ten minutes with 429', async () => {
    const ip = nextIp();
    for (let i = 0; i < 10; i += 1) {
      expect((await askCode(`ip-${i}@shopper.test`, HOST_A, ip)).status).toBe(202);
    }
    const r = await askCode('ip-10@shopper.test', HOST_A, ip);
    expect(r.status).toBe(429);
    expect(r.body.code).toBe('RATE_LIMITED');
    expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
    expect(await mailedCode('ip-10@shopper.test')).toBeUndefined();
    advance(10 * MINUTE);
    expect((await askCode('ip-10@shopper.test', HOST_A, ip)).status).toBe(202);
  });

  it('SEC-ABUSE-04 answers known and unknown addresses alike, in about the same time', async () => {
    const samples = 60;
    await env.sql(
      `insert into app.customer (tenant_id, id, email, email_verified_at)
       select $1, gen_random_uuid(), 'known-' || n || '@timing.test', now()
         from generate_series(0, $2::int - 1) n`,
      [a.businessId, samples],
    );
    const times = { known: [] as number[], unknown: [] as number[] };
    const shapes = new Set<string>();
    for (let i = 0; i < samples; i += 1) {
      for (const kind of ['known', 'unknown'] as const) {
        const start = performance.now();
        const r = await askCode(`${kind}-${i}@timing.test`);
        times[kind].push(performance.now() - start);
        const headers = Object.keys(r.headers)
          .filter((h) => !['date', 'x-request-id'].includes(h))
          .sort();
        shapes.add(JSON.stringify([r.status, r.body, headers]));
      }
    }
    expect(shapes.size).toBe(1);
    const median = (list: number[]) => [...list].sort((x, y) => x - y)[samples / 2]!;
    expect(Math.abs(median(times.known) - median(times.unknown))).toBeLessThan(10);
  });
});

describe('sessions', () => {
  it('SEC-TEN-02 refuses a session of store A on store B, as cookie or bearer', async () => {
    const { cookie, token } = await signIn('tenant@shopper.test');
    expect((await me(cookie, HOST_B)).status).toBe(401);
    expect((await store('GET', '/me', HOST_B, { bearer: token })).status).toBe(401);
    expect((await me(cookie, HOST_A)).status).toBe(200);
  });

  it('SEC-AUTH-04 revokes a planted session at sign-in and issues a new token', async () => {
    const planted = await signIn('attacker@shopper.test');
    const victim = await signIn('victim@shopper.test', HOST_A, { cookie: planted.cookie });
    expect(victim.token).not.toBe(planted.token);
    expect((await me(planted.cookie)).status).toBe(401);
    expect((await me(victim.cookie)).body.email).toBe('victim@shopper.test');
  });

  it('SEC-AUTH-04 ends a session after seven idle days', async () => {
    const { cookie } = await signIn('idle@shopper.test');
    advance(7 * DAY - MINUTE);
    expect((await me(cookie)).status).toBe(200);
    advance(7 * DAY);
    expect((await me(cookie)).status).toBe(401);
  });

  it('SEC-AUTH-04 ends a session thirty days after sign-in, however much it is used', async () => {
    const { cookie } = await signIn('old@shopper.test');
    for (let day = 6; day < 30; day += 6) {
      advance(6 * DAY);
      expect((await me(cookie)).status, `day ${day}`).toBe(200);
    }
    advance(6 * DAY);
    expect((await me(cookie)).status).toBe(401);
  });

  it('SEC-AUTH-04 refuses the token after logout, not only the cookie cleared', async () => {
    const { cookie, token } = await signIn('logout@shopper.test');
    const out = await store('POST', '/auth/logout', HOST_A, { cookie });
    expect(out.status).toBe(204);
    expect(out.setCookies[0]).toContain('Max-Age=0');
    expect((await me(cookie)).status).toBe(401);
    expect((await store('GET', '/me', HOST_A, { bearer: token })).status).toBe(401);
  });

  it('refuses cookie writes from another origin, the dashboard included', async () => {
    const { cookie } = await signIn('csrf@shopper.test');
    for (const o of [
      { origin: env.config.adminOrigin },
      { origin: `https://${HOST_B}` },
      { origin: null },
      { headers: { 'Sec-Fetch-Site': 'same-site' } },
    ]) {
      const r = await store('PATCH', '/me', HOST_A, { cookie, body: { name: 'Mallory' }, ...o });
      expect(r.status).toBe(403);
      expect(r.body.code).toBe('ORIGIN_NOT_ALLOWED');
    }
    expect((await me(cookie)).body.name).toBeNull();
  });
});

describe('profile and sign-in hooks', () => {
  it('SEC-IDOR-02 changes only the signed-in shopper’s own profile, and audits it', async () => {
    const one = await signIn('profile-one@shopper.test');
    const two = await signIn('profile-two@shopper.test');
    const r = await store('PATCH', '/me', HOST_A, {
      cookie: one.cookie,
      body: { name: 'Sample Shopper', phone: '+977 9800000000' },
    });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: one.id, name: 'Sample Shopper' });
    expect((await me(two.cookie)).body).toMatchObject({ name: null, phone: null });

    const cleared = await store('PATCH', '/me', HOST_A, {
      cookie: one.cookie,
      body: { phone: null },
    });
    expect(cleared.body).toMatchObject({ name: 'Sample Shopper', phone: null });
    for (const body of [{ email: 'new@shopper.test' }, { id: two.id }]) {
      const refused = await store('PATCH', '/me', HOST_A, { cookie: one.cookie, body });
      expect(refused.status).toBe(422);
    }

    const audit = await env.sql<{ action: string; row: string }>(
      `select action, row_to_json(l)::text as row from app.audit_log l
        where entity_id = $1 order by id`,
      [one.id],
    );
    expect(audit.map((x) => x.action)).toEqual([
      'customer.registered',
      'customer.signed_in',
      'customer.profile_updated',
      'customer.profile_updated',
    ]);
    for (const { row } of audit) {
      expect(row).not.toContain('profile-one@');
      expect(row).not.toContain('Sample Shopper');
    }
  });

  it('runs the claim hook only after a verified code, for this store and address', async () => {
    const email = 'claim@shopper.test';
    const code = await freshCode(email, HOST_B);
    const before = claims.length;
    await verify(email, wrong(code), HOST_B);
    expect(claims).toHaveLength(before);
    const r = await verify(email, code, HOST_B, { cookie: '__Host-store_cart=cart-token' });
    expect(claims).toHaveLength(before + 1);
    const claim = claims.at(-1)!;
    expect(claim).toMatchObject({
      tenantId: b.businessId,
      customerId: r.body.customer.id,
      email,
    });
    expect(claim.cookie('__Host-store_cart')).toBe('cart-token');
  });

  it('signs nobody in, and keeps the code, when a hook fails', async () => {
    const email = 'hook-fails@shopper.test';
    const code = await freshCode(email);
    failHook = true;
    const r = await verify(email, code);
    expect(r.status).toBe(500);
    expect(r.setCookies).toEqual([]);
    expect(await env.sql('select 1 from app.customer where email = $1', [email])).toEqual([]);
    failHook = false;
    expect((await verify(email, code)).status).toBe(200);
  });
});

describe('row-level security', () => {
  it('shows a store only its own shopper rows, none without a store, and refuses foreign writes', async () => {
    await signIn('rls@shopper.test', HOST_A);
    await signIn('rls@shopper.test', HOST_B);
    const pool = new pg.Pool({ connectionString: env.config.databaseUrl, max: 1 });
    try {
      const tenantDb = createTenantDb(pool);
      for (const table of [customer, customerSession, customerToken]) {
        const seen = await tenantDb.run({ tenantId: a.businessId }, (tx) =>
          tx.select({ tenantId: table.tenantId }).from(table),
        );
        expect(new Set(seen.map((r) => r.tenantId))).toEqual(new Set([a.businessId]));
        expect(await createDb(pool).select().from(table)).toEqual([]);
        const touched = await tenantDb.run({ tenantId: a.businessId }, (tx) =>
          tx.execute(sql`update ${table} set id = id where tenant_id = ${b.businessId}`),
        );
        expect(touched.rowCount).toBe(0);
      }
      await expect(
        tenantDb.run({ tenantId: a.businessId }, (tx) =>
          tx.insert(customer).values({
            tenantId: b.businessId,
            email: 'planted@shopper.test',
            emailVerifiedAt: new Date(),
          }),
        ),
      ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/row-level security/) } });
    } finally {
      await pool.end();
    }
  });
});
