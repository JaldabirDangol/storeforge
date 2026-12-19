/**
 * docs/security/security-tests.md section 9, for every table with a `tenant_id` column (read
 * from the catalog, so a new table is covered without anyone remembering to add it). Runs in a
 * database of its own: seeding one row per table drops its check constraints there.
 */
import pg from 'pg';
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyMigrations, applyRoles } from '../../src/migrate.js';
import { adminUrl, testPasswords, urlsFor } from '../support/env.js';
import { createTenants, errorOf, type Tenants } from '../support/seed.js';

const database = `sf_rls_${randomBytes(6).toString('hex')}`;
const urls = urlsFor(database);
let t: Tenants;
let tables: string[] = [];
let pool: pg.Pool;

async function withClient<T>(url: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

function valueFor(type: string, label: string | null): unknown {
  if (label !== null) return label;
  if (type.endsWith('[]')) return '{}';
  if (type === 'uuid') return randomUUID();
  if (/^(smallint|integer|bigint|numeric|real|double)/.test(type)) return 1;
  if (type === 'boolean') return false;
  if (/^(timestamp|date)/.test(type)) return new Date();
  if (type === 'jsonb' || type === 'json') return '{}';
  if (type === 'bytea') return randomBytes(8);
  const length = /\((\d+)\)$/.exec(type)?.[1];
  return randomBytes(6)
    .toString('hex')
    .slice(0, length ? Number(length) : undefined);
}

/** One row per table for the tenant, past foreign keys and check constraints. */
async function seed(c: pg.Client, table: string, tenantId: string): Promise<void> {
  const columns = await c.query<{ name: string; type: string; label: string | null }>(
    `select a.attname as name, format_type(a.atttypid, a.atttypmod) as type,
            (select e.enumlabel from pg_enum e where e.enumtypid = a.atttypid
              order by e.enumsortorder limit 1) as label
       from pg_attribute a
      where a.attrelid = ('app.' || quote_ident($1))::regclass and a.attnum > 0
        and not a.attisdropped and a.attnotnull and a.attidentity = '' and a.attgenerated = ''
        and (not a.atthasdef or a.attname = 'tenant_id')`,
    [table],
  );
  const names = columns.rows.map((r) => `"${r.name}"`);
  const values = columns.rows.map((r) =>
    r.name === 'tenant_id' ? tenantId : valueFor(r.type, r.label),
  );
  if (!columns.rows.some((r) => r.name === 'tenant_id')) {
    names.push('tenant_id');
    values.push(tenantId);
  }
  await c.query(
    `insert into app."${table}" (${names.join()}) values (${names.map((_, i) => `$${i + 1}`)})`,
    values,
  );
}

/** Runs `sql` as app_user with the tenant set for one transaction, then rolls back. */
async function asTenant(tenant: string | null, sql: string, values: unknown[] = []) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    if (tenant) await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
    return await c.query(sql, values);
  } finally {
    await c.query('rollback');
    c.release();
  }
}

const DENIED = /permission denied/;
const REFUSED = /row-level security|permission denied/;

beforeAll(async () => {
  await withClient(adminUrl, (c) => c.query(`create database "${database}"`));
  await applyRoles(urls.superuser, testPasswords);
  await applyMigrations(urls.migrate);
  t = await createTenants(urls.superuser, 'rls');
  await withClient(urls.superuser, async (c) => {
    tables = (
      await c.query<{ name: string }>(
        `select c.table_name as name from information_schema.columns c
          join information_schema.tables x using (table_schema, table_name)
         where c.table_schema = 'app' and c.column_name = 'tenant_id'
           and x.table_type = 'BASE TABLE' order by 1`,
      )
    ).rows.map((r) => r.name);
    const checks = await c.query<{ table: string; name: string }>(
      `select conrelid::regclass::text as table, quote_ident(conname) as name
         from pg_constraint where contype = 'c' and connamespace = 'app'::regnamespace`,
    );
    for (const check of checks.rows) {
      await c.query(`alter table ${check.table} drop constraint if exists ${check.name}`);
    }
    await c.query('set session_replication_role = replica');
    for (const table of tables) {
      await seed(c, table, t.a);
      await seed(c, table, t.b);
    }
  });
  pool = new pg.Pool({ connectionString: urls.user, max: 1 });
}, 120_000);

afterAll(async () => {
  await pool?.end();
  await withClient(adminUrl, (c) => c.query(`drop database if exists "${database}" with (force)`));
});

/** Rows app_user sees, or null where it may not read the table at all. */
async function visible(table: string, tenant: string | null): Promise<string[] | null> {
  try {
    const r = await asTenant(tenant, `select tenant_id from app."${table}"`);
    return r.rows.map((row: { tenant_id: string }) => row.tenant_id);
  } catch (err) {
    if (DENIED.test(String(err))) return null;
    throw err;
  }
}

/** Rows changed; a missing privilege counts as none. */
async function changed(sql: string, values: unknown[]): Promise<number> {
  try {
    return (await asTenant(t.a, sql, values)).rowCount ?? 0;
  } catch (err) {
    if (DENIED.test(String(err))) return 0;
    throw err;
  }
}

describe('SEC-RLS-01 every tenant table shows and changes only its own tenant', () => {
  it('SEC-RLS-01 select, update and delete never reach tenant B', async () => {
    expect(tables.length).toBeGreaterThan(25);
    for (const table of tables) {
      const rows = await visible(table, t.a);
      if (rows) expect(rows, table).toEqual([t.a]);
      const where = 'where tenant_id = $1';
      expect(
        await changed(`update app."${table}" set tenant_id = tenant_id ${where}`, [t.b]),
        table,
      ).toBe(0);
      expect(await changed(`delete from app."${table}" ${where}`, [t.b]), table).toBe(0);
    }
  });
});

describe('SEC-RLS-02 nothing without a tenant', () => {
  it('SEC-RLS-02 reads no row and inserts none', async () => {
    for (const table of tables) {
      expect((await visible(table, null)) ?? [], table).toEqual([]);
      const err = await errorOf(() =>
        asTenant(null, `insert into app."${table}" (tenant_id) values ($1)`, [t.a]),
      );
      expect(err, table).toMatch(REFUSED);
    }
  });
});

describe('SEC-RLS-03 WITH CHECK', () => {
  it('SEC-RLS-03 refuses a row for, or a move to, another tenant', async () => {
    for (const table of tables) {
      const insert = await errorOf(() =>
        asTenant(t.a, `insert into app."${table}" (tenant_id) values ($1)`, [t.b]),
      );
      expect(insert, table).toMatch(REFUSED);
      let moved = 0;
      try {
        moved = (await asTenant(t.a, `update app."${table}" set tenant_id = $1`, [t.b])).rowCount!;
      } catch (err) {
        expect(String(err), table).toMatch(REFUSED);
      }
      expect(moved, table).toBe(0);
    }
  });
});

describe('SEC-RLS-06 and SEC-RLS-09 one pooled connection', () => {
  const names = 'select tenant_id from app.tenant_settings';

  it('SEC-RLS-06 serves A, then B, then nobody, on the same backend', async () => {
    const pid = async () => (await pool.query('select pg_backend_pid() as pid')).rows[0].pid;
    const backend = await pid();
    expect((await asTenant(t.a, names)).rows).toEqual([{ tenant_id: t.a }]);
    expect((await asTenant(t.b, names)).rows).toEqual([{ tenant_id: t.b }]);
    expect((await pool.query(names)).rows).toEqual([]);
    expect(await pid()).toBe(backend);
  });

  it('SEC-RLS-09 control: a session-level setting does leak, so the suite can see a leak', async () => {
    const own = new pg.Pool({ connectionString: urls.user, max: 1 });
    try {
      // The lint rule bans exactly this; the control needs it to prove a leak is visible.
      // eslint-disable-next-line no-restricted-syntax
      await own.query(`select set_config('app.tenant_id', $1, false)`, [t.a]);
      expect((await own.query(names)).rows).toEqual([{ tenant_id: t.a }]);
    } finally {
      await own.end();
    }
  });
});
