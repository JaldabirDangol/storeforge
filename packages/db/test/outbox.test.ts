import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import {
  claimOutbox,
  enqueueOutbox,
  markOutboxFailed,
  markOutboxSent,
  releaseOutboxClaim,
} from '../src/outbox.js';
import { ORDER_MAIL_KINDS } from '../src/schema/index.js';
import { createDb, createTenantDb } from '../src/tenant-db.js';
import type { Db, TenantDb } from '../src/tenant-db.js';
import { uuidv7 } from '../src/uuidv7.js';
import { asSuperuser, createTenants, errorOf } from './support/seed.js';
import type { Tenants } from './support/seed.js';

const urls = inject('testDb');
const T0 = new Date('2026-12-19T10:00:00.000Z');
const at = (ms: number) => new Date(T0.getTime() + ms);
const LEASE = 5 * 60_000;
const payload = (to: string) => ({ to, url: `https://admin.test/verify?token=${uuidv7()}` });

let t: Tenants;
let userPool: pg.Pool;
let workerPool: pg.Pool;
let userDb: Db;
let userTenantDb: TenantDb;
let workerDb: Db;

beforeAll(async () => {
  t = await createTenants(urls.superuser, 'outbox');
  userPool = new pg.Pool({ connectionString: urls.user, max: 2 });
  workerPool = new pg.Pool({ connectionString: urls.worker, max: 5 });
  userDb = createDb(userPool);
  userTenantDb = createTenantDb(userPool);
  workerDb = createDb(workerPool);
});

afterAll(async () => {
  await userPool.end();
  await workerPool.end();
});

// Each test starts from an empty queue, so claims see only that test's rows.
beforeEach(async () => {
  await asSuperuser(urls.superuser, 'DELETE FROM app.outbox');
});

const enqueuePlatform = (to = 'staff@example.test', now = T0) =>
  enqueueOutbox(userDb, { kind: 'verify-email', payload: payload(to) }, now);
const enqueueInvitation = (tenantId: string, to = 'invitee@example.test', now = T0) =>
  userTenantDb.run({ tenantId }, (tx) =>
    enqueueOutbox(
      tx,
      { kind: 'invitation', tenantId, payload: { ...payload(to), businessName: 'Shop' } },
      now,
    ),
  );
const rowOf = async (id: string) =>
  (await asSuperuser(urls.superuser, 'SELECT * FROM app.outbox WHERE id = $1', [id])).rows[0];

describe('enqueue as app_user', () => {
  it('writes platform mail with no tenant set, and tenant mail inside its tenant', async () => {
    const platformId = await enqueuePlatform();
    const tenantId = await enqueueInvitation(t.a);
    expect(await rowOf(platformId)).toMatchObject({
      tenant_id: null,
      kind: 'verify-email',
      status: 'pending',
      attempts: 0,
    });
    expect(await rowOf(tenantId)).toMatchObject({ tenant_id: t.a, kind: 'invitation' });
  });

  it('cannot read, update or delete any outbox row, its own tenant included', async () => {
    await enqueueInvitation(t.a);
    for (const statement of [
      'SELECT * FROM app.outbox',
      "UPDATE app.outbox SET status = 'sent'",
      'DELETE FROM app.outbox',
    ]) {
      expect(await errorOf(() => userPool.query(statement))).toMatch(/permission denied/);
      expect(
        await errorOf(() => userTenantDb.run({ tenantId: t.a }, (tx) => tx.execute(statement))),
      ).toMatch(/permission denied/);
    }
  });

  it('rejects tenant mail for another tenant, or with no tenant set', async () => {
    const message = { kind: 'invitation' as const, tenantId: t.a, payload: payload('x@y.test') };
    expect(
      await errorOf(() => userTenantDb.run({ tenantId: t.b }, (tx) => enqueueOutbox(tx, message))),
    ).toMatch(/row-level security/);
    expect(await errorOf(() => enqueueOutbox(userDb, message))).toMatch(/row-level security/);
    const count = await asSuperuser(urls.superuser, 'SELECT count(*)::int AS n FROM app.outbox');
    expect(count.rows[0]?.n).toBe(0);
  });

  it('keeps platform kinds without a tenant and tenant kinds with one', async () => {
    // A tenant kind with no tenant, and a platform kind under a tenant: both refused by the check.
    expect(
      await errorOf(() =>
        userPool.query(
          `INSERT INTO app.outbox (id, kind, payload, next_attempt_at, created_at)
           VALUES ($1, 'invitation', '{}', now(), now())`,
          [uuidv7()],
        ),
      ),
    ).toMatch(/outbox_kind_check/);
    expect(
      await errorOf(() =>
        userTenantDb.run({ tenantId: t.a }, (tx) =>
          enqueueOutbox(tx, {
            kind: 'verify-email',
            tenantId: t.a,
            payload: payload('x@y.test'),
          } as never),
        ),
      ),
    ).toMatch(/outbox_kind_check/);
  });

  it('takes every order mail kind under a tenant, and none without one', async () => {
    for (const kind of ORDER_MAIL_KINDS) {
      await userTenantDb.run({ tenantId: t.a }, (tx) =>
        enqueueOutbox(tx, { kind, tenantId: t.a, payload: payload('buyer@example.test') }),
      );
      expect(
        await errorOf(() =>
          userPool.query(
            `INSERT INTO app.outbox (id, kind, payload, next_attempt_at, created_at)
             VALUES ($1, $2, '{}', now(), now())`,
            [uuidv7(), kind],
          ),
        ),
      ).toMatch(/outbox_kind_check/);
    }
    const rows = await asSuperuser(
      urls.superuser,
      `SELECT count(*)::int AS n FROM app.outbox WHERE tenant_id = $1 AND kind LIKE 'order-%'`,
      [t.a],
    );
    expect(rows.rows[0]?.n).toBe(ORDER_MAIL_KINDS.length);
  });
});

describe('the worker (app_worker)', () => {
  it('claims due rows of every tenant and platform mail, oldest first', async () => {
    const p = await enqueuePlatform('p@example.test', at(-3000));
    const a = await enqueueInvitation(t.a, 'a@example.test', at(-2000));
    const b = await enqueueInvitation(t.b, 'b@example.test', at(-1000));
    await enqueuePlatform('later@example.test', at(60_000)); // not due yet

    // The oldest due rows go first (RETURNING keeps no order, so compare as sets).
    const firstTwo = await claimOutbox(workerDb, { now: T0, limit: 2, leaseMs: LEASE });
    expect(new Set(firstTwo.map((c) => c.id))).toEqual(new Set([p, a]));
    const rest = await claimOutbox(workerDb, { now: T0, limit: 10, leaseMs: LEASE });
    expect(rest.map((c) => c.id)).toEqual([b]);
    const byId = new Map([...firstTwo, ...rest].map((c) => [c.id, c]));
    expect(byId.get(p)).toMatchObject({
      tenantId: null,
      attempts: 1,
      payload: { to: 'p@example.test' },
    });
    expect(byId.get(a)?.tenantId).toBe(t.a);
    expect(byId.get(b)?.tenantId).toBe(t.b);
    expect(await rowOf(a)).toMatchObject({ status: 'sending', locked_until: at(LEASE) });

    // Claimed rows are not handed out again while their lease runs.
    expect(await claimOutbox(workerDb, { now: at(1000), limit: 10, leaseMs: LEASE })).toEqual([]);
  });

  it('marks a row sent and clears the address and link', async () => {
    const id = await enqueuePlatform();
    const [claim] = await claimOutbox(workerDb, { now: T0, limit: 1, leaseMs: LEASE });
    expect(await markOutboxSent(workerDb, { ...claim!, now: at(500) })).toBe(true);
    expect(await rowOf(id)).toMatchObject({
      status: 'sent',
      payload: null,
      sent_at: at(500),
      locked_until: null,
    });
  });

  it('schedules a retry, then gives up and records the error', async () => {
    const id = await enqueuePlatform();
    const [first] = await claimOutbox(workerDb, { now: T0, limit: 1, leaseMs: LEASE });
    await markOutboxFailed(workerDb, { ...first!, error: 'timeout', retryAt: at(30_000) });
    expect(await rowOf(id)).toMatchObject({ status: 'pending', last_error: 'timeout' });
    expect(await claimOutbox(workerDb, { now: at(29_999), limit: 1, leaseMs: LEASE })).toEqual([]);

    const [second] = await claimOutbox(workerDb, { now: at(30_000), limit: 1, leaseMs: LEASE });
    expect(second).toMatchObject({ id, attempts: 2 });
    await markOutboxFailed(workerDb, { ...second!, error: '550 rejected', retryAt: null });
    expect(await rowOf(id)).toMatchObject({
      status: 'dead',
      payload: null,
      last_error: '550 rejected',
      attempts: 2,
    });
    expect(await claimOutbox(workerDb, { now: at(9e9), limit: 1, leaseMs: LEASE })).toEqual([]);
  });

  it('claims a row again when its lease runs out, and fences out the old claim', async () => {
    const id = await enqueuePlatform();
    const [stale] = await claimOutbox(workerDb, { now: T0, limit: 1, leaseMs: LEASE });
    const [again] = await claimOutbox(workerDb, { now: at(LEASE), limit: 1, leaseMs: LEASE });
    expect(again).toMatchObject({ id, attempts: 2 });
    // The first worker comes back late: its outcome is ignored.
    expect(await markOutboxSent(workerDb, { ...stale!, now: at(LEASE + 1) })).toBe(false);
    expect(await markOutboxSent(workerDb, { ...again!, now: at(LEASE + 1) })).toBe(true);
  });

  it('releases a claimed row untried, without counting the attempt', async () => {
    const id = await enqueuePlatform();
    const [claim] = await claimOutbox(workerDb, { now: T0, limit: 1, leaseMs: LEASE });
    expect(await releaseOutboxClaim(workerDb, claim!)).toBe(true);
    expect(await rowOf(id)).toMatchObject({ status: 'pending', attempts: 0, locked_until: null });
    expect(await releaseOutboxClaim(workerDb, claim!)).toBe(false);
    expect((await claimOutbox(workerDb, { now: T0, limit: 1, leaseMs: LEASE }))[0]).toMatchObject({
      id,
      attempts: 1,
    });
  });

  it('skips rows another transaction holds locked, without waiting', async () => {
    const locked = await enqueuePlatform('locked@example.test');
    const free = await enqueuePlatform('free@example.test');
    const holder = await workerPool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT id FROM app.outbox WHERE id = $1 FOR UPDATE', [locked]);
      const started = Date.now();
      const claimed = await claimOutbox(workerDb, { now: T0, limit: 10, leaseMs: LEASE });
      expect(Date.now() - started).toBeLessThan(2000);
      expect(claimed.map((c) => c.id)).toEqual([free]);
    } finally {
      await holder.query('ROLLBACK');
      holder.release();
    }
    expect((await claimOutbox(workerDb, { now: T0, limit: 10, leaseMs: LEASE }))[0]?.id).toBe(
      locked,
    );
  });

  it('hands each row to exactly one of several concurrent claimers', async () => {
    const ids = new Set<string>();
    for (let i = 0; i < 40; i += 1) ids.add(await enqueuePlatform(`r${i}@example.test`));
    const batches = await Promise.all(
      Array.from({ length: 5 }, () =>
        claimOutbox(workerDb, { now: T0, limit: 10, leaseMs: LEASE }),
      ),
    );
    const claimed = batches.flat().map((c) => c.id);
    expect(claimed).toHaveLength(40);
    expect(new Set(claimed)).toEqual(ids);
  });

  it('SEC-RLS-12 cannot insert, delete, move a row to another tenant or change its kind', async () => {
    const id = await enqueueInvitation(t.a);
    const attempts = [
      `INSERT INTO app.outbox (id, kind, payload, next_attempt_at, created_at)
       VALUES ('${uuidv7()}', 'verify-email', '{}', now(), now())`,
      `DELETE FROM app.outbox WHERE id = '${id}'`,
      `UPDATE app.outbox SET tenant_id = '${t.b}' WHERE id = '${id}'`,
      `UPDATE app.outbox SET kind = 'invitation' WHERE id = '${id}'`,
    ];
    for (const statement of attempts) {
      expect(await errorOf(() => workerPool.query(statement))).toMatch(/permission denied/);
    }
    expect(await rowOf(id)).toMatchObject({ tenant_id: t.a, kind: 'invitation' });
  });

  it('SEC-TEN-06 still sees no business table without a tenant set', async () => {
    await userTenantDb.run({ tenantId: t.a }, (tx) =>
      tx.execute(
        "insert into app.tenant_settings (tenant_id, store_name) values (app.current_tenant_id(), 'Outbox A') on conflict do nothing",
      ),
    );
    const r = await workerPool.query('SELECT count(*)::int AS n FROM app.tenant_settings');
    expect(r.rows[0]?.n).toBe(0);
  });
});
