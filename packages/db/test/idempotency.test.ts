import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  IDEMPOTENCY_KEY_TTL_MS,
  IDEMPOTENCY_LOCK_MS,
  claimIdempotencyKey,
  completeIdempotencyKey,
  releaseIdempotencyKey,
} from '../src/idempotency.js';
import { idempotencyKey } from '../src/schema/index.js';
import { createTenantDb } from '../src/tenant-db.js';
import type { TenantDb } from '../src/tenant-db.js';
import { asSuperuser, createTenants, errorOf } from './support/seed.js';
import type { Tenants } from './support/seed.js';

const urls = inject('testDb');
const HASH_1 = 'a'.repeat(64);
const HASH_2 = 'b'.repeat(64);
const T0 = new Date('2026-12-19T10:00:00.000Z');
const later = (ms: number) => new Date(T0.getTime() + ms);

let pool: pg.Pool;
let tenantDb: TenantDb;
let t: Tenants;
let n = 0;
/** A key no other test uses. */
const freshKey = () => `key-${Date.now()}-${(n += 1)}`;

beforeAll(async () => {
  t = await createTenants(urls.superuser, 'idem');
  pool = new pg.Pool({ connectionString: urls.user, max: 4 });
  tenantDb = createTenantDb(pool);
});

afterAll(async () => {
  await pool.end();
});

const claim = (key: string, requestHash = HASH_1, now = T0, tenantId = t.a) =>
  tenantDb.run({ tenantId }, (tx) => claimIdempotencyKey(tx, { tenantId, key, requestHash, now }));
const complete = (key: string, body: unknown, requestHash = HASH_1, tenantId = t.a) =>
  tenantDb.run({ tenantId }, (tx) =>
    completeIdempotencyKey(tx, {
      tenantId,
      key,
      requestHash,
      responseStatus: 201,
      responseBody: body,
    }),
  );

describe('idempotency keys as app_user', () => {
  it('claims a new key, then replays the stored response with its key order', async () => {
    const key = freshKey();
    expect(await claim(key)).toEqual({ outcome: 'claimed' });
    expect(await complete(key, { zeta: 1, alpha: { b: 2, a: 1 } })).toBe(true);
    const replay = await claim(key);
    expect(replay).toEqual({
      outcome: 'replay',
      responseStatus: 201,
      responseBody: { zeta: 1, alpha: { b: 2, a: 1 } },
    });
    if (replay.outcome !== 'replay') throw new Error('expected replay');
    expect(JSON.stringify(replay.responseBody)).toBe('{"zeta":1,"alpha":{"b":2,"a":1}}');
  });

  it('reports a different request hash as a mismatch, before and after completion', async () => {
    const key = freshKey();
    await claim(key);
    expect(await claim(key, HASH_2)).toEqual({ outcome: 'mismatch' });
    await complete(key, { ok: true });
    expect(await claim(key, HASH_2)).toEqual({ outcome: 'mismatch' });
  });

  it('reports a running claim as in progress until its lock runs out', async () => {
    const key = freshKey();
    await claim(key);
    expect(await claim(key)).toEqual({ outcome: 'in_progress' });
    expect(await claim(key, HASH_1, later(IDEMPOTENCY_LOCK_MS - 1))).toEqual({
      outcome: 'in_progress',
    });
    // Abandoned (the process died): the same request may take it over.
    expect(await claim(key, HASH_1, later(IDEMPOTENCY_LOCK_MS))).toEqual({ outcome: 'claimed' });
  });

  it('does not let a different request take over an abandoned claim', async () => {
    const key = freshKey();
    await claim(key);
    expect(await claim(key, HASH_2, later(IDEMPOTENCY_LOCK_MS + 1))).toEqual({
      outcome: 'mismatch',
    });
  });

  it('forgets a key after 24 hours, whatever the request', async () => {
    const key = freshKey();
    await claim(key);
    await complete(key, { ok: true });
    expect(await claim(key, HASH_2, later(IDEMPOTENCY_KEY_TTL_MS - 1))).toEqual({
      outcome: 'mismatch',
    });
    expect(await claim(key, HASH_2, later(IDEMPOTENCY_KEY_TTL_MS))).toEqual({
      outcome: 'claimed',
    });
    const rows = await tenantDb.run({ tenantId: t.a }, (tx) => tx.select().from(idempotencyKey));
    const row = rows.find((r) => r.key === key)!;
    expect(row).toMatchObject({ status: 'in_progress', requestHash: HASH_2, responseBody: null });
  });

  it('release frees the key for a retry; complete and release need the matching claim', async () => {
    const key = freshKey();
    await claim(key);
    expect(
      await tenantDb.run({ tenantId: t.a }, (tx) =>
        releaseIdempotencyKey(tx, { tenantId: t.a, key, requestHash: HASH_2 }),
      ),
    ).toBe(false);
    expect(await complete(key, {}, HASH_2)).toBe(false);
    expect(
      await tenantDb.run({ tenantId: t.a }, (tx) =>
        releaseIdempotencyKey(tx, { tenantId: t.a, key, requestHash: HASH_1 }),
      ),
    ).toBe(true);
    expect(await claim(key, HASH_2)).toEqual({ outcome: 'claimed' });
  });

  it('lets only one of many concurrent requests claim a key', async () => {
    const key = freshKey();
    const outcomes = await Promise.all([1, 2, 3, 4].map(() => claim(key)));
    expect(outcomes.filter((o) => o.outcome === 'claimed')).toHaveLength(1);
    expect(outcomes.filter((o) => o.outcome === 'in_progress')).toHaveLength(3);
  });
});

describe('idempotency keys are per tenant', () => {
  it('the same key in two tenants is two keys; neither sees the other', async () => {
    const key = freshKey();
    await claim(key, HASH_1, T0, t.a);
    await complete(key, { tenant: 'a' }, HASH_1, t.a);
    expect(await claim(key, HASH_2, T0, t.b)).toEqual({ outcome: 'claimed' });

    const seenByB = await tenantDb.run({ tenantId: t.b }, (tx) => tx.select().from(idempotencyKey));
    expect(seenByB.every((r) => r.tenantId === t.b)).toBe(true);
    expect(seenByB.some((r) => r.responseBody !== null)).toBe(false);
  });

  it('cannot complete or release another tenant key', async () => {
    const key = freshKey();
    await claim(key, HASH_1, T0, t.b);
    expect(
      await tenantDb.run({ tenantId: t.a }, (tx) =>
        completeIdempotencyKey(tx, {
          tenantId: t.b,
          key,
          requestHash: HASH_1,
          responseStatus: 200,
          responseBody: { stolen: true },
        }),
      ),
    ).toBe(false);
    expect(
      await tenantDb.run({ tenantId: t.a }, (tx) =>
        releaseIdempotencyKey(tx, { tenantId: t.b, key, requestHash: HASH_1 }),
      ),
    ).toBe(false);
    const r = await asSuperuser<{ status: string }>(
      urls.superuser,
      'SELECT status FROM app.idempotency_key WHERE tenant_id = $1 AND key = $2',
      [t.b, key],
    );
    expect(r.rows).toEqual([{ status: 'in_progress' }]);
  });

  it('rejects a row written for another tenant', async () => {
    const message = await errorOf(() =>
      tenantDb.run({ tenantId: t.a }, (tx) =>
        claimIdempotencyKey(tx, { tenantId: t.b, key: freshKey(), requestHash: HASH_1, now: T0 }),
      ),
    );
    expect(message).toMatch(/row-level security/);
  });

  it('returns no rows and refuses writes with no tenant set', async () => {
    const client = await pool.connect();
    try {
      const r = await client.query('SELECT * FROM app.idempotency_key');
      expect(r.rows).toEqual([]);
      const message = await errorOf(() =>
        client.query(
          `INSERT INTO app.idempotency_key
             (tenant_id, key, request_hash, status, locked_until, created_at, expires_at)
           VALUES ($1, 'k', $2, 'in_progress', now(), now(), now())`,
          [t.a, HASH_1],
        ),
      );
      expect(message).toMatch(/row-level security/);
    } finally {
      client.release();
    }
  });
});

describe('idempotency_key constraints', () => {
  it('rejects bad keys, hashes and status combinations', async () => {
    const insert = (key: string, hash: string, status: string, responseStatus: number | null) =>
      errorOf(() =>
        tenantDb.run({ tenantId: t.a }, (tx) =>
          tx.insert(idempotencyKey).values({
            tenantId: t.a,
            key,
            requestHash: hash,
            status: status as 'completed',
            responseStatus,
            lockedUntil: T0,
            createdAt: T0,
            expiresAt: T0,
          }),
        ),
      );
    expect(await insert('has space', HASH_1, 'in_progress', null)).toMatch(/key_check/);
    expect(await insert('k'.repeat(256), HASH_1, 'in_progress', null)).toMatch(/key_check/);
    expect(await insert(freshKey(), 'not-a-hash', 'in_progress', null)).toMatch(/hash_check/);
    expect(await insert(freshKey(), HASH_1, 'completed', null)).toMatch(/status_check/);
    expect(await insert(freshKey(), HASH_1, 'in_progress', 200)).toMatch(/status_check/);
    expect(await insert(freshKey(), HASH_1, 'done', 200)).toMatch(/status_check/);
  });

  it('the worker role has no access', async () => {
    const worker = new pg.Client({ connectionString: urls.worker });
    await worker.connect();
    try {
      expect(await errorOf(() => worker.query('SELECT * FROM app.idempotency_key'))).toMatch(
        /permission denied/,
      );
    } finally {
      await worker.end();
    }
  });
});
