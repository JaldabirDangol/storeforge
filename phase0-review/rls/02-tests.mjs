// Throwaway RLS spike tests for the Phase 0 review (issue 2). Not product code.
// node 02-tests.mjs   (expects the cluster from 01-bootstrap.sql on 127.0.0.1:5442,
// and PgBouncer in transaction mode on 127.0.0.1:6442; see README.md)
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
const require = createRequire('/tmp/phase0/rls/node/');
const pg = require('pg');

const HOST = '127.0.0.1', PORT = 5442, BOUNCER = 6442, DB = 'rlsspike';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const pw = { postgres: '', app_user: 'user', app_worker: 'worker', app_migrate: 'migrate', app_backup: 'backup' };
const cfg = (user, port = PORT) => ({ host: HOST, port, database: DB, user, password: pw[user] });

const results = [];
function record(id, name, expected, actual, pass) {
  results.push({ id, name, expected, actual: String(actual), pass });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${id} ${name}\n     expected: ${expected}\n     actual:   ${actual}`);
}
async function errOf(fn) { try { await fn(); return null; } catch (e) { return e.message; } }

// ---------- setup (superuser) ----------
const su = new pg.Client(cfg('postgres'));
await su.connect();
await su.query(`
  TRUNCATE app.job, app.customer_session, app.product, app.tenant CASCADE;
  INSERT INTO app.tenant VALUES ('${A}','store-a'), ('${B}','store-b');
  INSERT INTO app.product (tenant_id, name, price_minor, is_archived)
    SELECT t, 'p' || g, g * 100, g % 5 = 0 FROM unnest(array['${A}','${B}']::uuid[]) t, generate_series(1,10) g;
  INSERT INTO app.job (tenant_id, kind) VALUES ('${A}','email'), ('${B}','email'), ('${B}','webhook');
  INSERT INTO app.customer_session VALUES
    ('${A}', 'a1', now() - interval '1 day'), ('${A}', 'a2', now() + interval '1 day'),
    ('${B}', 'b1', now() - interval '1 day'), ('${B}', 'b2', now() + interval '1 day');
  DROP TABLE IF EXISTS app.policy_demo CASCADE;
  SET ROLE app_owner;
  CREATE TABLE app.policy_demo (tenant_id uuid NOT NULL, id int NOT NULL, hidden boolean NOT NULL DEFAULT false, PRIMARY KEY (tenant_id, id));
  ALTER TABLE app.policy_demo ENABLE ROW LEVEL SECURITY;
  ALTER TABLE app.policy_demo FORCE ROW LEVEL SECURITY;
  GRANT SELECT ON app.policy_demo TO app_user;
  RESET ROLE;
  INSERT INTO app.policy_demo SELECT t, g, g > 3 FROM unnest(array['${A}','${B}']::uuid[]) t, generate_series(1,5) g;
`);

const userPool = new pg.Pool({ ...cfg('app_user'), max: 2 });
// The TenantDb pattern: one transaction per request, tenant set with is_local = true.
async function withTenant(pool, tenantId, fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
  finally { c.release(); }
}
const countAs = async (c, sql = 'SELECT count(*)::int n FROM app.product') => (await c.query(sql)).rows[0].n;

// ---------- 1. permissive vs restrictive ----------
await su.query(`SET ROLE app_owner;
  CREATE POLICY only_restrictive ON app.policy_demo AS RESTRICTIVE FOR SELECT TO app_user
    USING (tenant_id = app.current_tenant_id()); RESET ROLE;`);
let n = await withTenant(userPool, A, c => countAs(c, 'SELECT count(*)::int n FROM app.policy_demo'));
record('1a', 'Restrictive policy alone, tenant A set', '0 rows (no permissive policy, so nothing is granted)', `${n} rows`, n === 0);
await su.query(`SET ROLE app_owner; DROP POLICY only_restrictive ON app.policy_demo;
  CREATE POLICY tenant_isolation ON app.policy_demo AS PERMISSIVE FOR SELECT TO app_user
    USING (tenant_id = app.current_tenant_id()); RESET ROLE;`);
n = await withTenant(userPool, A, c => countAs(c, 'SELECT count(*)::int n FROM app.policy_demo'));
record('1b', 'Permissive tenant policy, tenant A set', '5 rows (tenant A only, of 10)', `${n} rows`, n === 5);
await su.query(`SET ROLE app_owner; CREATE POLICY not_hidden ON app.policy_demo AS RESTRICTIVE FOR SELECT TO app_user
    USING (NOT hidden); RESET ROLE;`);
n = await withTenant(userPool, A, c => countAs(c, 'SELECT count(*)::int n FROM app.policy_demo'));
record('1c', 'Permissive tenant policy plus restrictive extra rule', '3 rows (tenant A AND not hidden)', `${n} rows`, n === 3);

// ---------- 2. transaction-local context on pooled connections ----------
{
  const c = await userPool.connect();
  const pid = (await c.query('SELECT pg_backend_pid() p')).rows[0].p;
  await c.query('BEGIN');
  await c.query("SELECT set_config('app.tenant_id', $1, true)", [A]);
  const inTx = await countAs(c);
  await c.query('COMMIT');
  const after = (await c.query("SELECT current_setting('app.tenant_id', true) v")).rows[0].v;
  const afterCount = await countAs(c);
  record('2a', 'set_config(..., true) inside a transaction, then COMMIT',
    '10 rows inside; setting empty and 0 rows after', `${inTx} inside; after: setting=${JSON.stringify(after)}, ${afterCount} rows`,
    inTx === 10 && after === '' && afterCount === 0);
  await c.query('BEGIN');
  await c.query("SELECT set_config('app.tenant_id', $1, true)", [A]);
  await c.query('ROLLBACK');
  const afterRb = (await c.query("SELECT current_setting('app.tenant_id', true) v")).rows[0].v;
  record('2b', 'Same, ending in ROLLBACK', 'setting empty after rollback', `setting=${JSON.stringify(afterRb)}`, afterRb === '');
  c.release();
  // next request gets the same pooled connection without setting a tenant
  const c2 = await userPool.connect();
  const pid2 = (await c2.query('SELECT pg_backend_pid() p')).rows[0].p;
  const leaked = await countAs(c2);
  record('2c', 'Next request on the same pooled connection, no tenant set',
    '0 rows (fails closed)', `${leaked} rows, same backend: ${pid === pid2}`, leaked === 0);
  const insErr = await errOf(() => c2.query("INSERT INTO app.product (tenant_id, name, price_minor) VALUES ($1,'x',1)", [A]));
  record('2d', 'Insert with no tenant set', 'rejected by WITH CHECK', insErr, /row-level security/.test(insErr || ''));
  c2.release();
  const crossErr = await errOf(() => withTenant(userPool, A, c3 =>
    c3.query("INSERT INTO app.product (tenant_id, name, price_minor) VALUES ($1,'x',1)", [B])));
  record('2e', 'Tenant A context inserts a tenant B row', 'rejected by WITH CHECK', crossErr, /row-level security/.test(crossErr || ''));
  const crossUpd = await withTenant(userPool, A, c3 => c3.query("UPDATE app.product SET name='hacked' WHERE tenant_id = $1", [B]));
  record('2f', 'Tenant A context updates tenant B rows by id', '0 rows updated', `${crossUpd.rowCount} rows updated`, crossUpd.rowCount === 0);
}
{
  // session-level set_config is the bug to avoid
  const pool1 = new pg.Pool({ ...cfg('app_user'), max: 1 });
  const c = await pool1.connect();
  await c.query("SELECT set_config('app.tenant_id', $1, false)", [A]);
  c.release();
  const c2 = await pool1.connect();
  const leaked = await countAs(c2);
  record('2g', 'Session-level set_config(..., false), next request sets nothing',
    'leaks: next request sees tenant A (this is the bug the design avoids)', `${leaked} rows visible`, leaked === 10);
  c2.release(); await pool1.end();
}

// ---------- 3. missing or empty setting ----------
{
  const fresh = new pg.Client(cfg('app_user')); await fresh.connect();
  const v = (await fresh.query("SELECT current_setting('app.tenant_id', true) v")).rows[0].v;
  const oldExpr = (await fresh.query("SELECT current_setting('app.tenant_id', true)::uuid v")).rows[0].v;
  await fresh.query('BEGIN'); await fresh.query("SELECT set_config('app.tenant_id', $1, true)", [A]); await fresh.query('COMMIT');
  const v2 = (await fresh.query("SELECT current_setting('app.tenant_id', true) v")).rows[0].v;
  const oldErr = await errOf(() => fresh.query("SELECT current_setting('app.tenant_id', true)::uuid v"));
  const newExpr = (await fresh.query('SELECT app.current_tenant_id() v')).rows[0].v;
  record('3a', 'Setting on a brand-new connection', 'NULL', JSON.stringify(v), v === null);
  record('3b', 'Setting after an earlier transaction set it locally', "'' (empty string, not NULL)", JSON.stringify(v2), v2 === '');
  record('3c', "Old draft's expression current_setting(...)::uuid on a reused connection",
    'error, so every query on that connection fails', oldErr, /invalid input syntax for type uuid/.test(oldErr || ''));
  record('3d', "Fixed expression nullif(current_setting(...), '')::uuid", 'NULL in both cases, 0 rows',
    `fresh=${oldExpr}, reused=${newExpr}`, oldExpr === null && newExpr === null);
  const badErr = await errOf(async () => { await fresh.query('BEGIN'); await fresh.query("SELECT set_config('app.tenant_id','not-a-uuid',true)"); await countAs(fresh); });
  await fresh.query('ROLLBACK');
  record('3e', 'Malformed tenant id in the setting', 'query errors (fails closed)', badErr, /invalid input syntax/.test(badErr || ''));
  await fresh.end();
}

// ---------- 4. table owner and FORCE ----------
{
  const m = new pg.Client(cfg('app_migrate')); await m.connect();
  const noInherit = await errOf(() => m.query('SELECT count(*) FROM app.product'));
  record('4a', 'Migration login without SET ROLE', 'no access (membership is INHERIT FALSE)', noInherit, /permission denied/.test(noInherit || ''));
  await m.query('SET ROLE app_owner');
  const forced = await countAs(m);
  record('4b', 'Table owner, FORCE ROW LEVEL SECURITY on, no tenant', '0 rows (owner is not exempt)', `${forced} rows`, forced === 0);
  await m.query('ALTER TABLE app.product NO FORCE ROW LEVEL SECURITY');
  const unforced = await countAs(m);
  record('4c', 'Table owner, FORCE off', 'all 20 rows (owner bypasses RLS)', `${unforced} rows`, unforced === 20);
  await m.query('ALTER TABLE app.product FORCE ROW LEVEL SECURITY');
  // migrations: DDL works under FORCE, but a data backfill as owner silently touches nothing
  await m.query("ALTER TABLE app.product ADD COLUMN IF NOT EXISTS sku text");
  await m.query('CREATE INDEX IF NOT EXISTS product_tenant_name_idx ON app.product (tenant_id, name)');
  const chk = await errOf(() => m.query('ALTER TABLE app.product ADD CONSTRAINT price_nonneg CHECK (price_minor >= 0)'));
  const ownerBackfill = await m.query("UPDATE app.product SET sku = 'S-' || name");
  record('4d', 'Migration as owner: add column, index, CHECK, then backfill',
    'DDL works; the backfill updates 0 rows (RLS hides them)', `DDL ok: ${chk === null}; backfill updated ${ownerBackfill.rowCount}`,
    chk === null && ownerBackfill.rowCount === 0);
  await m.query('RESET ROLE');
  await m.query('SET ROLE app_xtenant');
  const grantErr = await errOf(() => m.query("UPDATE app.product SET sku = 'S-' || name"));
  await m.query('RESET ROLE');
  await su.query('GRANT UPDATE (sku) , SELECT ON app.product TO app_xtenant');
  await m.query('SET ROLE app_xtenant');
  const xBackfill = await m.query("UPDATE app.product SET sku = 'S-' || name");
  await m.query('RESET ROLE');
  await su.query('REVOKE UPDATE (sku), SELECT ON app.product FROM app_xtenant');
  record('4e', 'Cross-tenant backfill as app_xtenant, granted only for that migration',
    'needs an explicit grant; then updates all 20 rows', `before grant: ${grantErr ? 'denied' : 'allowed'}; after: ${xBackfill.rowCount} rows`,
    !!grantErr && xBackfill.rowCount === 20);
  await m.end();
}

// ---------- 5. what each runtime role can and cannot do ----------
{
  const u = new pg.Client(cfg('app_user')); await u.connect();
  const tries = {
    'SET ROLE app_owner': 'SET ROLE app_owner',
    'SET ROLE app_worker': 'SET ROLE app_worker',
    'SET ROLE app_xtenant': 'SET ROLE app_xtenant',
    'SET SESSION AUTHORIZATION app_worker': 'SET SESSION AUTHORIZATION app_worker',
    'CREATE TABLE': 'CREATE TABLE app.evil (id int)',
    'DISABLE ROW LEVEL SECURITY': 'ALTER TABLE app.product DISABLE ROW LEVEL SECURITY',
    'DROP POLICY': 'DROP POLICY tenant_isolation ON app.product',
    'ALTER ROLE ... BYPASSRLS': 'ALTER ROLE app_user BYPASSRLS',
    'call cross-tenant function': 'SELECT app.purge_expired_customer_sessions()',
    'CREATE in public': 'CREATE TABLE public.evil (id int)',
  };
  const denied = [];
  for (const [k, sql] of Object.entries(tries)) { const e = await errOf(() => u.query(sql)); denied.push(`${k}: ${e ? 'denied' : 'ALLOWED'}`); }
  record('5a', 'app_user escalation attempts (10)', 'all denied', denied.join('; '), denied.every(d => d.endsWith('denied')));
  // set_config is not a privilege: RLS stops bugs, not someone who can run any SQL as app_user
  await u.query('BEGIN'); await u.query("SELECT set_config('app.tenant_id', $1, true)", [B]);
  const switched = await countAs(u); await u.query('COMMIT');
  record('5b', 'app_user sets another tenant id itself', 'allowed (limit of RLS; SQL injection must be prevented in code)', `${switched} tenant B rows visible`, switched === 10);
  await u.end();

  const w = new pg.Pool({ ...cfg('app_worker'), max: 2 });
  const jobs = (await w.query('SELECT count(*)::int n FROM app.job')).rows[0].n;
  const prodNoTenant = (await w.query('SELECT count(*)::int n FROM app.product')).rows[0].n;
  record('5c', 'Worker claims jobs, no tenant set', 'sees all 3 jobs, 0 products', `${jobs} jobs, ${prodNoTenant} products`, jobs === 3 && prodNoTenant === 0);
  const perJob = await withTenant(w, B, c => countAs(c));
  record('5d', 'Worker runs a tenant B job (sets tenant per job transaction)', '10 products, tenant B only', `${perJob} products`, perJob === 10);
  const wIns = await errOf(() => withTenant(w, B, c => c.query("INSERT INTO app.product (tenant_id,name,price_minor) VALUES ($1,'x',1)", [B])));
  const wSess = await errOf(() => w.query('SELECT * FROM app.customer_session'));
  const wRole = await errOf(() => w.query('SET ROLE app_xtenant'));
  record('5e', 'Worker: insert products, read sessions directly, SET ROLE app_xtenant',
    'all denied (not granted)', `insert: ${wIns ? 'denied' : 'ALLOWED'}; sessions: ${wSess ? 'denied' : 'ALLOWED'}; set role: ${wRole ? 'denied' : 'ALLOWED'}`,
    !!wIns && !!wSess && !!wRole);
  const purged = (await w.query('SELECT app.purge_expired_customer_sessions() n')).rows[0].n;
  const left = (await su.query('SELECT count(*)::int n FROM app.customer_session')).rows[0].n;
  record('5f', 'Worker calls the one cross-tenant maintenance function', 'deletes 2 expired sessions across both tenants, keeps 2', `deleted ${purged}, ${left} left`, Number(purged) === 2 && left === 2);
  await w.end();

  const clients = []; let limitErr = null;
  for (let i = 0; i < 6; i++) { const c = new pg.Client(cfg('app_worker')); try { await c.connect(); clients.push(c); } catch (e) { limitErr = e.message; } }
  record('5g', 'Worker opens a 6th connection (CONNECTION LIMIT 5)', 'refused', limitErr, /too many connections/.test(limitErr || ''));
  for (const c of clients) await c.end();

  const env = { ...process.env, PGPASSWORD: 'backup' };
  let dumpOk;
  try { const out = execFileSync('/usr/lib/postgresql/16/bin/pg_dump', ['-h', HOST, '-p', String(PORT), '-U', 'app_backup', '-d', DB, '--data-only', '-t', 'app.product'], { env }).toString(); dumpOk = (out.match(/^1111|^2222/gm) || []).length; } catch (e) { dumpOk = e.message; }
  let userDump;
  try { execFileSync('/usr/lib/postgresql/16/bin/pg_dump', ['-h', HOST, '-p', String(PORT), '-U', 'app_user', '-d', DB, '--data-only', '-t', 'app.product'], { env: { ...process.env, PGPASSWORD: 'user' }, stdio: 'pipe' }); userDump = 'ALLOWED'; } catch (e) { userDump = (e.stderr || '').toString().split('\n').find(l => /error/i.test(l)) || 'failed'; }
  const b = new pg.Client(cfg('app_backup')); await b.connect();
  const bWrite = await errOf(() => b.query("DELETE FROM app.product")); await b.end();
  record('5h', 'Backups: pg_dump as app_backup, as app_user; app_backup tries to write',
    'backup dumps all 20 rows; app_user dump refused; backup cannot write',
    `backup rows: ${dumpOk}; app_user: ${userDump}; backup delete: ${bWrite ? 'denied' : 'ALLOWED'}`,
    dumpOk === 20 && userDump !== 'ALLOWED' && !!bWrite);
}

// ---------- 6. PgBouncer in transaction mode ----------
{
  const a = new pg.Client(cfg('app_user', BOUNCER)); const b = new pg.Client(cfg('app_user', BOUNCER));
  await a.connect(); await b.connect();
  await a.query('BEGIN'); await a.query("SELECT set_config('app.tenant_id', $1, true)", [A]);
  const pidA = (await a.query('SELECT pg_backend_pid() p')).rows[0].p; const inA = await countAs(a); await a.query('COMMIT');
  const pidB = (await b.query('SELECT pg_backend_pid() p')).rows[0].p; const inB = await countAs(b);
  const param = (await b.query('SELECT count(*)::int n FROM app.tenant WHERE slug = $1', ['store-a'])).rows[0].n;
  record('6a', 'PgBouncer (transaction mode, 1 server connection): client 1 sets tenant locally, client 2 reads',
    'client 2 gets the same server connection and sees 0 rows', `same server connection: ${pidA === pidB}; client 1 ${inA} rows, client 2 ${inB} rows; parameterised query ok: ${param === 1}`,
    pidA === pidB && inA === 10 && inB === 0 && param === 1);
  await a.query("SELECT set_config('app.tenant_id', $1, false)", [A]);
  const leak = await countAs(b);
  record('6b', 'PgBouncer: client 1 uses session-level set_config, client 2 reads',
    'leaks to a different client (the bug the design avoids)', `client 2 sees ${leak} tenant A rows`, leak === 10);
  await a.query("SELECT set_config('app.tenant_id', '', false)");
  await a.end(); await b.end();
}

// ---------- 7. views, definer functions, indexes ----------
{
  await su.query(`SET ROLE app_owner;
    ALTER TABLE app.policy_demo NO FORCE ROW LEVEL SECURITY;
    CREATE OR REPLACE VIEW app.demo_definer AS SELECT * FROM app.policy_demo;
    CREATE OR REPLACE VIEW app.demo_invoker WITH (security_invoker = true) AS SELECT * FROM app.policy_demo;
    GRANT SELECT ON app.demo_definer, app.demo_invoker TO app_user; RESET ROLE;`);
  const d = await withTenant(userPool, A, c => countAs(c, 'SELECT count(*)::int n FROM app.demo_definer'));
  const i = await withTenant(userPool, A, c => countAs(c, 'SELECT count(*)::int n FROM app.demo_invoker'));
  record('7a', 'View without security_invoker (owner-run, FORCE off) vs with it',
    'default view leaks all tenants; security_invoker view shows tenant A only', `default: ${d} rows; security_invoker: ${i} rows`, d === 10 && i === 3);
  await su.query(`SET ROLE app_owner; ALTER TABLE app.policy_demo FORCE ROW LEVEL SECURITY; RESET ROLE;`);
  const dForced = await withTenant(userPool, A, c => countAs(c, 'SELECT count(*)::int n FROM app.demo_definer'));
  record('7b', 'Same default view once FORCE is on', '0 rows (owner has no policy, fails closed)', `${dForced} rows`, dForced === 0);

  await su.query(`INSERT INTO app.tenant SELECT gen_random_uuid(), 'bulk-' || g FROM generate_series(1,200) g;
    INSERT INTO app.product (tenant_id, name, price_minor) SELECT t.id, 'bulk' || g, g FROM app.tenant t, generate_series(1,500) g WHERE t.slug LIKE 'bulk-%';
    ANALYZE app.product;`);
  const plan = await withTenant(userPool, A, c => c.query("EXPLAIN SELECT id, name FROM app.product WHERE name = 'p3'"));
  const text = plan.rows.map(r => r['QUERY PLAN']).join(' | ');
  record('7c', 'EXPLAIN as app_user, tenant A set, 100,020 products', 'index scan on (tenant_id, ...), no sequential scan', text, !/Seq Scan/.test(text) && /Index/.test(text));
  const total = (await su.query('SELECT count(*)::int n FROM app.product')).rows[0].n;
  console.log('products in table:', total);
}

await userPool.end(); await su.end();
const failed = results.filter(r => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
const fs = await import('node:fs');
fs.writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify(results, null, 2));
process.exit(failed ? 1 : 0);
