import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { claimIdempotencyKey } from '../src/idempotency.js';
import { auditLog, idempotencyKey, tenantDomain, tenantSettings } from '../src/schema/index.js';
import { createDb, createTenantDb } from '../src/tenant-db.js';
import type { Db, TenantDb } from '../src/tenant-db.js';
import {
  addVerifiedStoreHost,
  normalizeStoreHost,
  resolveTenantByHost,
} from '../src/tenant-domain.js';
import { asSuperuser, createTenants, errorOf } from './support/seed.js';
import type { Tenants } from './support/seed.js';

const urls = inject('testDb');
const RLS_ERROR = /row-level security/;

let pool: pg.Pool;
let db: Db;
let tenantDb: TenantDb;
let t: Tenants;
// Unique per run: tenant_domain.host is unique across the whole table.
const run = Date.now().toString(36);
const hosts = {
  a: `shop-a-${run}.example.com`,
  aSecond: `www.shop-a-${run}.example.com`,
  aUnverified: `pending-a-${run}.example.com`,
  b: `shop-b-${run}.example.com`,
};

beforeAll(async () => {
  t = await createTenants(urls.superuser, `dom-${run}`);
  pool = new pg.Pool({ connectionString: urls.user, max: 1 });
  db = createDb(pool);
  tenantDb = createTenantDb(pool);
  for (const key of ['a', 'b'] as const) {
    const tenantId = t[key];
    await tenantDb.run({ tenantId }, async (tx) => {
      await tx.insert(tenantSettings).values({ tenantId, storeName: `Store ${key}` });
      await tx.insert(auditLog).values({ tenantId, action: 'x', entityType: 'y' });
      await claimIdempotencyKey(tx, {
        tenantId,
        key: `k-${key}`,
        requestHash: 'c'.repeat(64),
        now: new Date(),
      });
    });
  }
  await tenantDb.run({ tenantId: t.a }, async (tx) => {
    await addVerifiedStoreHost(tx, { tenantId: t.a, host: hosts.a });
    await addVerifiedStoreHost(tx, { tenantId: t.a, host: hosts.aSecond });
    await tx.insert(tenantDomain).values({ tenantId: t.a, host: hosts.aUnverified });
  });
  await tenantDb.run({ tenantId: t.b }, (tx) =>
    addVerifiedStoreHost(tx, { tenantId: t.b, host: hosts.b }),
  );
});

afterAll(async () => {
  await pool.end();
});

/** Runs `fn` as app_user with only app.request_host set, as the host lookup does. */
function asHostLookup<T>(
  host: string,
  fn: (tx: Parameters<Parameters<Db['transaction']>[0]>[0]) => Promise<T>,
) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.request_host', ${host}, true)`);
    return fn(tx);
  });
}

describe('normalizeStoreHost', () => {
  it('lower-cases and drops one trailing dot', () => {
    expect(normalizeStoreHost('Shop.Example.COM.')).toBe('shop.example.com');
    expect(normalizeStoreHost('shop.localhost')).toBe('shop.localhost');
  });

  it('rejects anything that is not a plain host name', () => {
    for (const bad of [
      '',
      ' ',
      'shop.example.com:443',
      '[::1]',
      'shop_example.com',
      '-shop.example.com',
      'shop..example.com',
      "x' or '1'='1",
      '%',
      'a'.repeat(254),
      undefined,
      null,
    ]) {
      expect(normalizeStoreHost(bad)).toBeNull();
    }
  });
});

describe('resolveTenantByHost as app_user', () => {
  it('finds the business of a verified host, whatever its case', async () => {
    expect(await resolveTenantByHost(db, hosts.a)).toBe(t.a);
    expect(await resolveTenantByHost(db, hosts.aSecond.toUpperCase())).toBe(t.a);
    expect(await resolveTenantByHost(db, hosts.b)).toBe(t.b);
  });

  it('returns null for an unknown, unverified or malformed host', async () => {
    expect(await resolveTenantByHost(db, `nobody-${run}.example.com`)).toBeNull();
    expect(await resolveTenantByHost(db, hosts.aUnverified)).toBeNull();
    expect(await resolveTenantByHost(db, '%')).toBeNull();
    expect(await resolveTenantByHost(db, `${hosts.a}:443`)).toBeNull();
  });

  it('leaves the pooled connection with no request host and no tenant', async () => {
    await resolveTenantByHost(db, hosts.a);
    // The pool has one connection, so this runs on the same one.
    const r = await pool.query<{ host: string | null; tenant: string | null }>(
      'select app.current_request_host() as host, app.current_tenant_id() as tenant',
    );
    expect(r.rows).toEqual([{ host: null, tenant: null }]);
    expect((await pool.query('select * from app.tenant_domain')).rows).toEqual([]);
  });
});

describe('the host_lookup policy cannot leak other rows or tenants', () => {
  it('shows exactly the one row named by the request host, and no other domain', async () => {
    const rows = await asHostLookup(hosts.a, (tx) => tx.select().from(tenantDomain));
    expect(rows.map((r) => [r.tenantId, r.host])).toEqual([[t.a, hosts.a]]);
  });

  it('shows nothing for an unverified, unknown or pattern-like host', async () => {
    for (const host of [hosts.aUnverified, `nobody-${run}.example.com`, '%', '', '*']) {
      expect(await asHostLookup(host, (tx) => tx.select().from(tenantDomain))).toEqual([]);
    }
  });

  it('shows no row of any other tenant table, for its own tenant or another', async () => {
    const seen = await asHostLookup(hosts.a, async (tx) => ({
      settings: await tx.select().from(tenantSettings),
      audit: await tx.select().from(auditLog),
      keys: await tx.select().from(idempotencyKey),
    }));
    expect(seen).toEqual({ settings: [], audit: [], keys: [] });
  });

  it('allows no writes: updates and deletes change nothing, inserts are refused', async () => {
    const changed = await asHostLookup(hosts.a, async (tx) => ({
      updated: await tx
        .update(tenantDomain)
        .set({ verifiedAt: null })
        .returning({ host: tenantDomain.host }),
      deleted: await tx.delete(tenantDomain).returning({ host: tenantDomain.host }),
    }));
    expect(changed).toEqual({ updated: [], deleted: [] });
    expect(
      await errorOf(() =>
        asHostLookup(hosts.a, (tx) =>
          tx.insert(tenantDomain).values({ tenantId: t.b, host: `planted-${run}.example.com` }),
        ),
      ),
    ).toMatch(RLS_ERROR);
    expect(await resolveTenantByHost(db, hosts.a)).toBe(t.a);
  });

  it('is not granted to app_worker', async () => {
    const worker = new pg.Client({ connectionString: urls.worker });
    await worker.connect();
    try {
      await worker.query('begin');
      await worker.query("select set_config('app.request_host', $1, true)", [hosts.a]);
      await expect(worker.query('select * from app.tenant_domain')).rejects.toThrow(
        /permission denied/,
      );
    } finally {
      await worker.query('rollback').catch(() => undefined);
      await worker.end();
    }
  });
});

describe('tenant_domain under tenant isolation', () => {
  it('lists only the tenant’s own hosts', async () => {
    const rows = await tenantDb.run({ tenantId: t.b }, (tx) => tx.select().from(tenantDomain));
    expect(rows.map((r) => r.host)).toEqual([hosts.b]);
  });

  it('refuses a row for another tenant, and a host another tenant already has', async () => {
    expect(
      await errorOf(() =>
        tenantDb.run({ tenantId: t.b }, (tx) =>
          tx.insert(tenantDomain).values({ tenantId: t.a, host: `other-${run}.example.com` }),
        ),
      ),
    ).toMatch(RLS_ERROR);
    expect(
      await errorOf(() =>
        tenantDb.run({ tenantId: t.b }, (tx) =>
          addVerifiedStoreHost(tx, { tenantId: t.b, host: hosts.a }),
        ),
      ),
    ).toMatch(/tenant_domain_host_key/);
    expect(await resolveTenantByHost(db, hosts.a)).toBe(t.a);
  });

  it('adds a host idempotently and keeps the first verification time', async () => {
    const first = new Date('2026-12-01T00:00:00Z');
    const host = `again-${run}.example.com`;
    await tenantDb.run({ tenantId: t.b }, async (tx) => {
      await addVerifiedStoreHost(tx, { tenantId: t.b, host, now: first });
      await addVerifiedStoreHost(tx, { tenantId: t.b, host, now: new Date() });
    });
    const r = await asSuperuser<{ verified_at: Date }>(
      urls.superuser,
      'select verified_at from app.tenant_domain where host = $1',
      [host],
    );
    expect(r.rows.map((x) => x.verified_at.toISOString())).toEqual([first.toISOString()]);
  });

  it('rejects host names the lookup could never match', async () => {
    for (const host of ['Shop.Example.com', 'shop.example.com:443', 'shop example.com']) {
      expect(
        await errorOf(() =>
          tenantDb.run({ tenantId: t.b }, (tx) =>
            tx.insert(tenantDomain).values({ tenantId: t.b, host, verifiedAt: new Date() }),
          ),
        ),
      ).toMatch(/tenant_domain_host_check/);
    }
  });
});
