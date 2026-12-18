# RLS spike (Phase 0 review, issue 2)

Throwaway check of the tenant-isolation design on a real database. Not product code.
Run on 2026-12-17 against PostgreSQL 16.15 (Ubuntu package) and PgBouncer 1.22.0.
The production plan targets PostgreSQL 18; nothing tested here changed between 16 and 18.

## Files
- `01-bootstrap.sql`: roles, schema, policies, grants and one cross-tenant maintenance function.
- `02-tests.mjs`: 33 checks with node-postgres 8.23.1 (Pool max 2, plus PgBouncer). Output in `test-output.txt`, machine-readable in `results.json`.
- `03-audit.sql`: the CI audit. Every query must return 0 rows. `audit-output.txt` is the clean run (it flags the one bad view the tests made on purpose), `audit-negative-output.txt` shows it catching four problems planted on purpose.
- `pgbouncer.ini`: transaction mode, one server connection, so every client shares it.

## How it was run
```
useradd -m pgtest
su pgtest -c "/usr/lib/postgresql/16/bin/initdb -D /tmp/phase0/rls/data -U postgres --auth=trust"
su pgtest -c "/usr/lib/postgresql/16/bin/pg_ctl -D /tmp/phase0/rls/data -o '-p 5442 -c listen_addresses=127.0.0.1' start"
psql -h 127.0.0.1 -p 5442 -U postgres -c 'create database rlsspike'
psql -h 127.0.0.1 -p 5442 -U postgres -d rlsspike -v ON_ERROR_STOP=1 -f 01-bootstrap.sql
apt-get install -y pgbouncer && su pgtest -c "pgbouncer -d pgbouncer.ini"
(cd /tmp/phase0/rls/node && npm install pg@8)
node 02-tests.mjs                     # 33/33 passed
psql ... -d rlsspike -f 03-audit.sql
```

## Limits of this spike
- The cluster used `trust` auth, so passwords and pg_hba rules were not exercised. Production uses scram-sha-256 and per-role pg_hba lines.
- One PgBouncer server connection makes connection reuse certain; real pools reuse less predictably, which only makes a leak rarer, not impossible.
- The worker test is a direct query, not pg-boss. pg-boss needs its own schema; give it to app_worker with no tenant data in it.

## Results summary
All 33 checks passed. Findings that change the architecture doc:
1. A restrictive policy on its own hides every row (test 1a). The old draft had exactly that. Use a PERMISSIVE tenant policy, plus restrictive ones only to narrow further.
2. After a transaction-local set_config ends, `current_setting('app.tenant_id', true)` returns `''`, not NULL (3b). The old draft's `::uuid` cast then errors on every reused connection (3c). Use `nullif(..., '')::uuid` (3d).
3. FORCE ROW LEVEL SECURITY is needed or the owner, and any default view or SECURITY DEFINER function it owns, sees every tenant (4c, 7a).
4. Under FORCE, a data backfill run as the owner silently updates 0 rows (4d). Cross-tenant backfills run as app_xtenant with a grant made for that migration only (4e).
5. Session-level set_config leaks to the next request, and through PgBouncer to a different client (2g, 6b). Transaction-local set_config does not (2a to 2c, 6a).
6. The worker does not need BYPASSRLS (5c to 5f). BYPASSRLS stays on two roles: app_xtenant (NOLOGIN, owns the maintenance functions) and app_backup (read-only).
7. RLS does not stop code that can run arbitrary SQL as app_user: it can set another tenant id (5b).
