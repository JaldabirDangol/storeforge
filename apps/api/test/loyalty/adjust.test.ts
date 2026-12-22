/**
 * Staff looking at a customer's points and adjusting them: the balance and ledger, the required
 * reason, the audit trail, a balance that never goes below zero (also under concurrent
 * requests), the permission only owners and admins hold, and another store.
 */
import { ROLE_PERMISSIONS } from '@storeforge/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SHOPPER_SESSION_COOKIE } from '../../src/modules/customers/index.js';
import { AuthTestEnv, nextIp, type CallOptions } from '../support/auth.js';
import { api, createTeam, must, type Team } from '../support/catalog.js';

const env = new AuthTestEnv();
const PROGRAM = {
  enabled: true,
  spendPerPoint: 10_000,
  pointValue: 100,
  minRedeemPoints: 1,
  maxRedeemPercent: 50,
  expiryDays: 365,
  referralsEnabled: false,
  referrerPoints: 200,
  friendPoints: 50,
  referralMinSubtotal: 0,
  referralLimit: 5,
};

interface Store {
  team: Team;
  host: string;
}
let A: Store;
let B: Store;

async function setUpStore(label: string): Promise<Store> {
  const host = `${label}.test.example`;
  const team = await createTeam(env, label);
  await env.sql(
    `insert into app.tenant_domain (tenant_id, host, verified_at) values ($1, $2, now())`,
    [team.owner.businessId, host],
  );
  return { team, host };
}

beforeAll(async () => {
  await env.start('multi', []);
  A = await setUpStore('loyadj-a');
  B = await setUpStore('loyadj-b');
}, 240_000);

afterAll(async () => {
  await env.stop();
});

const store = (method: string, path: string, s: Store, o: CallOptions = {}) =>
  env.call(method, `/api/v1/store${path}`, {
    host: s.host,
    origin: `https://${s.host}`,
    ip: nextIp(),
    ...o,
  });

let serial = 0;
/** A signed-in shopper of the store: their customer id and session cookie. */
async function shopper(s: Store) {
  const email = `adj${++serial}@example.test`;
  must(await store('POST', '/auth/code', s, { body: { email } }), 202);
  const [row] = await env.sql<{ code: string }>(
    `select payload->>'code' as code from app.outbox
      where kind = 'shopper-code' and payload->>'to' = $1 order by id desc limit 1`,
    [email],
  );
  const r = must(await store('POST', '/auth/verify', s, { body: { email, code: row!.code } }), 200);
  const session = r.setCookies
    .find((c) => c.startsWith(`${SHOPPER_SESSION_COOKIE}=`))!
    .split(';')[0]!;
  const [c] = await env.sql<{ id: string }>('select id from app.customer where email = $1', [
    email,
  ]);
  return { id: c!.id, session };
}

const view = (s: Store, who: 'owner' | 'admin' | 'manager' | 'staff', id: string) =>
  api(env, s.team[who], 'GET', `/loyalty/customers/${id}`);
const adjust = (s: Store, who: 'owner' | 'admin' | 'manager' | 'staff', id: string, b: unknown) =>
  api(env, s.team[who], 'POST', `/loyalty/customers/${id}/adjust`, b);

describe('the permission', () => {
  it('belongs to owners and admins only', () => {
    expect(ROLE_PERMISSIONS.owner).toContain('loyalty:adjust');
    expect(ROLE_PERMISSIONS.admin).toContain('loyalty:adjust');
    expect(ROLE_PERMISSIONS.manager).not.toContain('loyalty:adjust');
    expect(ROLE_PERMISSIONS.staff).not.toContain('loyalty:adjust');
  });
});

describe('adjusting a customer’s points', () => {
  let me: Awaited<ReturnType<typeof shopper>>;

  beforeAll(async () => {
    me = await shopper(A);
  });

  it('is refused while the store has no points program', async () => {
    const off = must(await view(A, 'owner', me.id), 200).body;
    expect(off).toEqual({ enabled: false, balance: 0, entries: [] });
    expect(
      must(await adjust(A, 'owner', me.id, { points: 5, reason: 'Goodwill' }), 409).body.code,
    ).toBe('LOYALTY_OFF');
    must(await api(env, A.team.owner, 'PUT', '/loyalty', PROGRAM), 200);
  });

  it('needs the permission, a reason and a whole number of points', async () => {
    const ok = { points: 5, reason: 'Goodwill after a late delivery' };
    must(await adjust(A, 'manager', me.id, ok), 403);
    must(await adjust(A, 'staff', me.id, ok), 403);
    must(
      await env.call('POST', `/api/v1/admin/loyalty/customers/${me.id}/adjust`, {
        host: env.config.adminHost,
        body: ok,
      }),
      401,
    );
    must(await adjust(A, 'owner', me.id, { points: 5 }), 422);
    must(await adjust(A, 'owner', me.id, { points: 5, reason: '   ' }), 422);
    must(await adjust(A, 'owner', me.id, { points: 5, reason: 'x\u0000y z' }), 422);
    must(await adjust(A, 'owner', me.id, { points: 0, reason: 'Nothing' }), 422);
    must(await adjust(A, 'owner', me.id, { points: 1.5, reason: 'Half' }), 422);
    must(await adjust(A, 'owner', me.id, { points: 2_000_000, reason: 'Too many' }), 422);
    expect(must(await view(A, 'owner', me.id), 200).body.balance).toBe(0);
  });

  it('lets staff with the customers permission see, but not change', async () => {
    must(await view(A, 'manager', me.id), 200);
    must(await view(A, 'staff', me.id), 403);
  });

  it('adds points, shows them in the ledger with the reason, and audits it', async () => {
    const res = must(
      await adjust(A, 'admin', me.id, { points: 40, reason: 'Goodwill after a late delivery' }),
      200,
    ).body;
    expect(res.balance).toBe(40);
    expect(res.entries[0]).toMatchObject({
      type: 'adjust',
      points: 40,
      note: 'Goodwill after a late delivery',
      orderNumber: null,
    });
    expect(res.entries[0].expiresAt).not.toBeNull();
    const audit = await env.sql<{ actor_user_id: string; data: Record<string, unknown> }>(
      `select actor_user_id, data from app.audit_log where action = 'loyalty.adjust' and entity_id = $1`,
      [me.id],
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]!.actor_user_id).toBe(A.team.admin.userId);
    expect(audit[0]!.data).toMatchObject({ points: 40, balanceBefore: 0 });

    // The shopper sees the points, but never the staff's note.
    const mine = must(await store('GET', '/me/loyalty', A, { cookie: me.session }), 200).body;
    expect(mine.balance).toBe(40);
    expect(JSON.stringify(mine)).not.toContain('late delivery');
  });

  it('takes points off, and never below zero', async () => {
    must(await adjust(A, 'owner', me.id, { points: -41, reason: 'Correction' }), 422);
    const res = must(
      await adjust(A, 'owner', me.id, { points: -15, reason: 'Correction' }),
      200,
    ).body;
    expect(res.balance).toBe(25);
    expect(res.entries[0]).toMatchObject({ type: 'adjust', points: -15, note: 'Correction' });
    expect(res.entries).toHaveLength(2);
    must(await adjust(A, 'owner', me.id, { points: -25, reason: 'Emptied' }), 200);
    expect(must(await view(A, 'owner', me.id), 200).body.balance).toBe(0);
    must(await adjust(A, 'owner', me.id, { points: -1, reason: 'Already empty' }), 422);
  });

  it('cannot overdraw when several requests arrive at once', async () => {
    const racer = await shopper(A);
    must(await adjust(A, 'owner', racer.id, { points: 10, reason: 'Start' }), 200);
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        adjust(A, i % 2 ? 'owner' : 'admin', racer.id, { points: -4, reason: 'Race' }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 422, 422, 422, 422]);
    const body = must(await view(A, 'owner', racer.id), 200).body;
    expect(body.balance).toBe(2);
    const [total] = await env.sql<{ sum: string }>(
      'select sum(points)::text as sum from app.loyalty_entry where customer_id = $1',
      [racer.id],
    );
    expect(Number(total!.sum)).toBe(2);
  });

  it('keeps one store out of another’s customers', async () => {
    must(await view(B, 'owner', me.id), 404);
    must(await adjust(B, 'owner', me.id, { points: 5, reason: 'Sneaky' }), 404);
    must(await view(A, 'owner', '00000000-0000-4000-8000-000000000000'), 404);
    expect(
      await env.sql(`select 1 from app.loyalty_entry where tenant_id = $1`, [
        B.team.owner.businessId,
      ]),
    ).toHaveLength(0);
  });
});
