import { and, eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { auditLog, tenantSettings } from '../src/schema/index.js';
import { createDb, createTenantDb, InvalidTenantContextError } from '../src/tenant-db.js';
import type { TenantDb } from '../src/tenant-db.js';
import { uuidv7 } from '../src/uuidv7.js';
import { asSuperuser, createTenants, errorOf } from './support/seed.js';
import type { Tenants } from './support/seed.js';

const urls = inject('testDb');
const RLS_ERROR = /row-level security/;
const DENIED = /permission denied/;

let userPool: pg.Pool;
let tenantDb: TenantDb;
let t: Tenants;
const auditIds: Record<'a' | 'b', string> = { a: '', b: '' };

beforeAll(async () => {
  t = await createTenants(urls.superuser, 'iso');
  userPool = new pg.Pool({ connectionString: urls.user, max: 2 });
  tenantDb = createTenantDb(userPool);

  // Seed through the same path the API uses: app_user inside TenantDb.run.
  for (const key of ['a', 'b'] as const) {
    const tenantId = t[key];
    auditIds[key] = await tenantDb.run({ tenantId }, async (tx) => {
      await tx.insert(tenantSettings).values({ tenantId, storeName: `Store ${key.toUpperCase()}` });
      const rows = await tx
        .insert(auditLog)
        .values([
          {
            tenantId,
            action: 'settings.created',
            entityType: 'tenant_settings',
            entityId: tenantId,
          },
          { tenantId, action: 'store.opened', entityType: 'organization', data: { by: key } },
        ])
        .returning({ id: auditLog.id });
      return rows[0]!.id;
    });
  }
});

afterAll(async () => {
  await userPool.end();
});

describe('tenant A as app_user cannot reach tenant B', () => {
  it('lists only its own rows', async () => {
    const { settings, audit } = await tenantDb.run({ tenantId: t.a }, async (tx) => ({
      settings: await tx.select().from(tenantSettings),
      audit: await tx.select().from(auditLog),
    }));
    expect(settings.map((r) => r.tenantId)).toEqual([t.a]);
    expect(settings[0]).toMatchObject({
      currency: 'NPR',
      timezone: 'Asia/Kathmandu',
      storeName: 'Store A',
    });
    expect(audit).toHaveLength(2);
    expect(audit.every((r) => r.tenantId === t.a)).toBe(true);
  });

  it('gets nothing by tenant B ids', async () => {
    const { settings, audit } = await tenantDb.run({ tenantId: t.a }, async (tx) => ({
      settings: await tx.select().from(tenantSettings).where(eq(tenantSettings.tenantId, t.b)),
      audit: await tx
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.tenantId, t.b), eq(auditLog.id, auditIds.b))),
    }));
    expect(settings).toEqual([]);
    expect(audit).toEqual([]);
  });

  it('updates and deletes nothing of tenant B', async () => {
    const { updated, deleted } = await tenantDb.run({ tenantId: t.a }, async (tx) => ({
      updated: await tx
        .update(tenantSettings)
        .set({ storeName: 'hacked' })
        .where(eq(tenantSettings.tenantId, t.b))
        .returning(),
      deleted: await tx.delete(tenantSettings).where(eq(tenantSettings.tenantId, t.b)).returning(),
    }));
    expect(updated).toEqual([]);
    expect(deleted).toEqual([]);

    const real = await asSuperuser(
      urls.superuser,
      'SELECT store_name FROM app.tenant_settings WHERE tenant_id = $1',
      [t.b],
    );
    expect(real.rows).toEqual([{ store_name: 'Store B' }]);
  });

  it('can update its own settings row', async () => {
    const updated = await tenantDb.run({ tenantId: t.a }, (tx) =>
      tx
        .update(tenantSettings)
        .set({ locale: 'ne' })
        .returning({ tenantId: tenantSettings.tenantId }),
    );
    expect(updated).toEqual([{ tenantId: t.a }]);
  });

  it('cannot change or delete audit_log rows at all (append-only), its own or tenant B', async () => {
    for (const id of [auditIds.a, auditIds.b]) {
      const upd = await errorOf(() =>
        tenantDb.run({ tenantId: t.a }, (tx) =>
          tx.update(auditLog).set({ action: 'x' }).where(eq(auditLog.id, id)),
        ),
      );
      const del = await errorOf(() =>
        tenantDb.run({ tenantId: t.a }, (tx) => tx.delete(auditLog).where(eq(auditLog.id, id))),
      );
      expect(upd).toMatch(DENIED);
      expect(del).toMatch(DENIED);
    }
    const real = await asSuperuser(
      urls.superuser,
      'SELECT count(*)::int AS n FROM app.audit_log WHERE tenant_id = ANY($1)',
      [[t.a, t.b]],
    );
    expect(real.rows[0]).toEqual({ n: 4 });
  });

  it("rejects inserting a row with tenant B's id (WITH CHECK)", async () => {
    const auditErr = await errorOf(() =>
      tenantDb.run({ tenantId: t.a }, (tx) =>
        tx.insert(auditLog).values({ tenantId: t.b, action: 'forged', entityType: 'x' }),
      ),
    );
    expect(auditErr).toMatch(RLS_ERROR);

    const other = (await createTenants(urls.superuser, 'wc')).a; // an organization with no settings yet
    const settingsErr = await errorOf(() =>
      tenantDb.run({ tenantId: t.a }, (tx) =>
        tx.insert(tenantSettings).values({ tenantId: other, storeName: 'forged' }),
      ),
    );
    expect(settingsErr).toMatch(RLS_ERROR);
  });

  it('rejects moving its own row to tenant B (WITH CHECK on update)', async () => {
    const err = await errorOf(() =>
      tenantDb.run({ tenantId: t.a }, (tx) => tx.update(tenantSettings).set({ tenantId: t.b })),
    );
    expect(err).toMatch(RLS_ERROR);
    const real = await asSuperuser(
      urls.superuser,
      'SELECT count(*)::int AS n FROM app.tenant_settings WHERE tenant_id = $1',
      [t.a],
    );
    expect(real.rows[0]).toEqual({ n: 1 });
  });
});

describe('no tenant set', () => {
  it('reads zero rows and rejects inserts, through Drizzle and through the raw pool', async () => {
    const db = createDb(userPool);
    expect(await db.select().from(tenantSettings)).toEqual([]);
    expect(await db.select().from(auditLog)).toEqual([]);
    expect((await userPool.query('SELECT * FROM app.tenant_settings')).rowCount).toBe(0);

    const insErr = await errorOf(() =>
      db.insert(auditLog).values({ tenantId: t.a, action: 'no-tenant', entityType: 'x' }),
    );
    expect(insErr).toMatch(RLS_ERROR);
    const updated = await db.update(tenantSettings).set({ storeName: 'x' }).returning();
    expect(updated).toEqual([]);
  });

  it('SEC-RLS-04 SEC-RLS-05 a pooled connection that just served tenant A has no tenant afterwards', async () => {
    const pool = new pg.Pool({ connectionString: urls.user, max: 1 });
    try {
      const tdb = createTenantDb(pool);
      const pidInside = await tdb.run({ tenantId: t.a }, async (tx) => {
        const rows = await tx.select().from(tenantSettings);
        expect(rows).toHaveLength(1);
        const r = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
        return r.rows[0]!.pid;
      });

      const after = await pool.query<{
        pid: number;
        setting: string | null;
        tenant: string | null;
      }>(
        "SELECT pg_backend_pid() AS pid, current_setting('app.tenant_id', true) AS setting, app.current_tenant_id() AS tenant",
      );
      expect(after.rows[0]).toEqual({ pid: pidInside, setting: '', tenant: null });
      expect((await pool.query('SELECT * FROM app.tenant_settings')).rowCount).toBe(0);

      // Same after a transaction that failed and rolled back.
      await expect(
        tdb.run({ tenantId: t.a }, async () => {
          throw new Error('boom');
        }),
      ).rejects.toThrow('boom');
      const afterRollback = await pool.query(
        'SELECT pg_backend_pid() AS pid, app.current_tenant_id() AS tenant',
      );
      expect(afterRollback.rows[0]).toEqual({ pid: pidInside, tenant: null });
      expect((await pool.query('SELECT * FROM app.audit_log')).rowCount).toBe(0);
    } finally {
      await pool.end();
    }
  });
});

describe('TenantDb', () => {
  it('rejects a tenant id or user id that is not a UUID before touching the database', async () => {
    const calls: string[] = [];
    const fn = async () => {
      calls.push('called');
    };
    await expect(tenantDb.run({ tenantId: "x' OR true --" }, fn)).rejects.toBeInstanceOf(
      InvalidTenantContextError,
    );
    await expect(tenantDb.run({ tenantId: '' }, fn)).rejects.toBeInstanceOf(
      InvalidTenantContextError,
    );
    await expect(tenantDb.run({ tenantId: t.a, userId: 'not-a-uuid' }, fn)).rejects.toBeInstanceOf(
      InvalidTenantContextError,
    );
    expect(calls).toEqual([]);
  });

  it('sets app.current_user_id() for the transaction only', async () => {
    const userId = uuidv7();
    const inside = await tenantDb.run({ tenantId: t.a, userId }, async (tx) => {
      const r = await tx.execute<{ tenant: string; user: string }>(
        sql`select app.current_tenant_id() as tenant, app.current_user_id() as user`,
      );
      return r.rows[0];
    });
    expect(inside).toEqual({ tenant: t.a, user: userId });

    const noUser = await tenantDb.run({ tenantId: t.a }, async (tx) => {
      const r = await tx.execute<{ user: string | null }>(
        sql`select app.current_user_id() as user`,
      );
      return r.rows[0]!.user;
    });
    expect(noUser).toBeNull();
  });
});

describe('app_worker', () => {
  it('SEC-RLS-11 sees nothing without a tenant, only that tenant with one, and cannot write settings', async () => {
    const pool = new pg.Pool({ connectionString: urls.worker, max: 1 });
    try {
      expect(await createDb(pool).select().from(tenantSettings)).toEqual([]);
      const workerDb = createTenantDb(pool);
      const rows = await workerDb.run({ tenantId: t.b }, (tx) => tx.select().from(auditLog));
      expect(rows).toHaveLength(2);
      expect(rows.every((r) => r.tenantId === t.b)).toBe(true);

      const err = await errorOf(() =>
        workerDb.run({ tenantId: t.b }, (tx) =>
          tx.update(tenantSettings).set({ storeName: 'worker' }),
        ),
      );
      expect(err).toMatch(DENIED);
    } finally {
      await pool.end();
    }
  });
});
