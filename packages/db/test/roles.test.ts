import pg from 'pg';
import { beforeAll, describe, expect, inject, it } from 'vitest';
import { createTenantDb } from '../src/tenant-db.js';
import { createTenants, errorOf } from './support/seed.js';
import type { Tenants } from './support/seed.js';

const urls = inject('testDb');
let t: Tenants;

async function withClient<T>(url: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

beforeAll(async () => {
  t = await createTenants(urls.superuser, 'roles');
  const pool = new pg.Pool({ connectionString: urls.user, max: 1 });
  await createTenantDb(pool).run({ tenantId: t.a }, (tx) =>
    tx.execute(
      "insert into app.tenant_settings (tenant_id, store_name) values (app.current_tenant_id(), 'Roles A')",
    ),
  );
  await createTenantDb(pool).run({ tenantId: t.b }, (tx) =>
    tx.execute(
      "insert into app.tenant_settings (tenant_id, store_name) values (app.current_tenant_id(), 'Roles B')",
    ),
  );
  await pool.end();
});

describe('SEC-RLS-10 app_user cannot escalate', () => {
  const attempts: Record<string, string> = {
    'SET ROLE app_owner': 'SET ROLE app_owner',
    'SET ROLE app_xtenant': 'SET ROLE app_xtenant',
    'SET ROLE app_worker': 'SET ROLE app_worker',
    'SET SESSION AUTHORIZATION': 'SET SESSION AUTHORIZATION app_owner',
    'CREATE TABLE in app': 'CREATE TABLE app.evil (id int)',
    'CREATE TABLE in public': 'CREATE TABLE public.evil (id int)',
    'CREATE TEMP TABLE': 'CREATE TEMP TABLE evil (id int)',
    'DISABLE ROW LEVEL SECURITY': 'ALTER TABLE app.tenant_settings DISABLE ROW LEVEL SECURITY',
    'NO FORCE ROW LEVEL SECURITY': 'ALTER TABLE app.audit_log NO FORCE ROW LEVEL SECURITY',
    'DROP POLICY': 'DROP POLICY tenant_isolation ON app.tenant_settings',
    'ALTER ROLE BYPASSRLS': 'ALTER ROLE app_user BYPASSRLS',
    'CREATE FUNCTION in app':
      'CREATE FUNCTION app.evil() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$',
    'DELETE organization': 'DELETE FROM app.organization',
  };

  for (const [name, statement] of Object.entries(attempts)) {
    it(`denies ${name}`, async () => {
      const err = await withClient(urls.user, (c) => errorOf(() => c.query(statement)));
      expect(err).not.toBeNull();
      expect(err).toMatch(/permission denied|must be|not allowed|must have/i);
    });
  }
});

describe('migration and backup logins', () => {
  it('SEC-RLS-14 app_migrate inherits nothing: no access until SET ROLE app_owner', async () => {
    await withClient(urls.migrate, async (c) => {
      expect(await errorOf(() => c.query('SELECT * FROM app.tenant_settings'))).toMatch(
        /permission denied/,
      );
      await c.query('SET ROLE app_owner');
      // Under FORCE the owner is not exempt: no tenant, no rows.
      const r = await c.query('SELECT * FROM app.tenant_settings');
      expect(r.rowCount).toBe(0);
    });
  });

  it('SEC-RLS-13 app_backup reads every tenant and writes nothing', async () => {
    await withClient(urls.backup, async (c) => {
      const r = await c.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM app.tenant_settings WHERE tenant_id = ANY($1)',
        [[t.a, t.b]],
      );
      expect(r.rows[0]).toEqual({ n: 2 });
      expect(await errorOf(() => c.query('DELETE FROM app.tenant_settings'))).toMatch(
        /permission denied/,
      );
    });
  });
});
