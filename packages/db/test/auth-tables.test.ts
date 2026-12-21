import pg from 'pg';
import { describe, expect, inject, it } from 'vitest';
import { uuidv7 } from '../src/uuidv7.js';
import { errorOf } from './support/seed.js';

const urls = inject('testDb');
const AUTH_TABLES = [
  'user',
  'session',
  'account',
  'verification',
  'member',
  'invitation',
  'rate_limit',
  'two_factor',
];

async function withClient<T>(url: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

describe('staff auth tables (migration 0004)', () => {
  it('are global tables owned by app_owner, without tenant_id', async () => {
    const { rows } = await withClient(urls.superuser, (c) =>
      c.query<{ relname: string; owner: string; has_tenant: boolean }>(
        `select c.relname, pg_get_userbyid(c.relowner) as owner,
                exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'tenant_id') as has_tenant
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'app' and c.relname = any($1)`,
        [AUTH_TABLES],
      ),
    );
    expect(rows.map((r) => r.relname).sort()).toEqual([...AUTH_TABLES].sort());
    for (const r of rows) {
      expect(r.owner).toBe('app_owner');
      expect(r.has_tenant).toBe(false);
    }
  });

  it('grant app_user only what Better Auth needs, and app_worker only the pruning of rate_limit', async () => {
    const privileges = await withClient(urls.superuser, (c) =>
      c.query<{ table_name: string; grantee: string; privilege_type: string }>(
        `select table_name, grantee, privilege_type from information_schema.role_table_grants
          where table_schema = 'app' and table_name = any($1) and grantee in ('app_user', 'app_worker')`,
        [AUTH_TABLES],
      ),
    );
    const byTable = new Map<string, string[]>();
    const worker = privileges.rows.filter((r) => r.grantee === 'app_worker');
    expect(worker.map((r) => `${r.table_name}:${r.privilege_type}`).sort()).toEqual([
      'rate_limit:DELETE',
      'rate_limit:SELECT',
    ]);
    for (const r of privileges.rows.filter((x) => x.grantee !== 'app_worker')) {
      expect(r.grantee).toBe('app_user');
      byTable.set(r.table_name, [...(byTable.get(r.table_name) ?? []), r.privilege_type].sort());
    }
    const rw = ['INSERT', 'SELECT', 'UPDATE'];
    const rwd = ['DELETE', 'INSERT', 'SELECT', 'UPDATE'];
    expect(Object.fromEntries(byTable)).toEqual({
      user: rw,
      account: rw,
      invitation: rw,
      session: rwd,
      verification: rwd,
      member: rwd,
      rate_limit: rwd,
      two_factor: rwd,
    });
  });

  it('enforce one membership per user and business, built-in roles and lower-case emails', async () => {
    const orgId = uuidv7();
    const userId = uuidv7();
    const errors = await withClient(urls.user, async (c) => {
      await c.query('insert into app.organization (id, name, slug) values ($1, $2, $3)', [
        orgId,
        'Auth tables',
        `auth-tables-${orgId}`,
      ]);
      await c.query('insert into app."user" (id, name, email) values ($1, $2, $3)', [
        userId,
        'A',
        `a-${userId}@example.com`,
      ]);
      const member =
        'insert into app.member (id, organization_id, user_id, role) values ($1, $2, $3, $4)';
      await c.query(member, [uuidv7(), orgId, userId, 'owner']);
      return {
        duplicate: await errorOf(() => c.query(member, [uuidv7(), orgId, userId, 'staff'])),
        badRole: await errorOf(() => c.query(member, [uuidv7(), orgId, uuidv7(), 'superuser'])),
        upperEmail: await errorOf(() =>
          c.query('insert into app."user" (id, name, email) values ($1, $2, $3)', [
            uuidv7(),
            'B',
            'Mixed@Example.com',
          ]),
        ),
        deleteUser: await errorOf(() => c.query('delete from app."user" where id = $1', [userId])),
      };
    });
    expect(errors.duplicate).toMatch(/member_organization_user_key/);
    expect(errors.badRole).toMatch(/member_role_check|foreign key/);
    expect(errors.upperEmail).toMatch(/user_email_lower_check/);
    expect(errors.deleteUser).toMatch(/permission denied/);
  });

  it('SEC-RLS-12 are out of reach for app_worker', async () => {
    const err = await withClient(urls.worker, (c) =>
      errorOf(() => c.query('select * from app.session')),
    );
    expect(err).toMatch(/permission denied/);
  });
});
