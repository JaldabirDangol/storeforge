/** The permission guard sets the request tenant, so @Idempotent() works on /admin routes. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthTestEnv, captureRuns, type Actor } from '../support/auth.js';

const env = new AuthTestEnv();
let ownerA: Actor & { businessId: string };
let ownerB: Actor & { businessId: string };

beforeAll(async () => {
  await env.start('multi');
  ownerA = await env.createOwner('owner-a@idem.test', 'Shop A');
  ownerB = await env.createOwner('owner-b@idem.test', 'Shop B');
}, 120_000);

afterAll(async () => {
  await env.stop();
});

const capture = (by: Actor, key: string) =>
  env.call('POST', '/api/v1/admin/__test/orders/7/capture', {
    cookie: by.cookie,
    body: {},
    headers: { 'Idempotency-Key': key },
  });

describe('@Idempotent() behind @RequirePermission', () => {
  it('runs once and replays the first response for the same key', async () => {
    const before = captureRuns;
    const first = await capture(ownerA, 'capture-key-1');
    const again = await capture(ownerA, 'capture-key-1');
    expect(first.status).toBe(201);
    expect(again.status).toBe(201);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body).toEqual(first.body);
    expect(first.body.orgId).toBe(ownerA.businessId);
    expect(captureRuns - before).toBe(1);
  });

  it('keeps keys per business: the same key in another business is a new request', async () => {
    const before = captureRuns;
    const other = await capture(ownerB, 'capture-key-1');
    expect(other.status).toBe(201);
    expect(other.headers['idempotent-replayed']).toBeUndefined();
    expect(other.body.orgId).toBe(ownerB.businessId);
    expect(captureRuns - before).toBe(1);
  });

  it('stores the key under the business the guard resolved', async () => {
    const rows = await env.sql<{ tenant_id: string }>(
      "select tenant_id from app.idempotency_key where key = 'capture-key-1' order by tenant_id",
    );
    expect(rows.map((r) => r.tenant_id).sort()).toEqual(
      [ownerA.businessId, ownerB.businessId].sort(),
    );
  });
});
