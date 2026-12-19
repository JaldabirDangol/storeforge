# Multi-tenant isolation

> Part of the Phase 0 architecture approved by the owner on 17 December 2026. Source: the Phase 0 architecture proposal (full copy in `docs/_source/phase0-architecture-proposal.md`).

### 7. Multi-tenant isolation strategy

Isolation is enforced in three layers, and the database layer alone is enough to stop a cross-tenant read: shared tables with `tenant_id`, a tenant-scoped data-access wrapper, and PostgreSQL RLS policies the application role cannot bypass.

**Layer 1: schema.** `tenant_id` on every tenant table, composite unique keys and composite foreign keys `(tenant_id, id)`. A product in tenant A cannot reference a category in tenant B; the database rejects it.

**Layer 2: data access.** Services never receive the raw Drizzle client. They receive `TenantDb`, created per request by the tenancy interceptor:

```ts
// sketch of the contract, not final code
await tenantDb.run(async (tx) => {
  // the wrapper already ran, inside this transaction:
  // select set_config('app.tenant_id', $1, true)
  // select set_config('app.user_id',   $2, true)
  return tx.select().from(products).where(eq(products.status, 'active'));
});
```

The `true` argument makes the setting transaction-local, so it disappears at commit and can never leak to the next request that borrows the same pooled connection. Values are passed as bound parameters, never string-built.

**Layer 3: RLS.** Every tenant table has row-level security enabled and forced, and one permissive policy. Drizzle writes the policy with `pgPolicy` (and `.enableRLS()` on the stable release, see Issue 1). If Drizzle Kit does not emit `FORCE ROW LEVEL SECURITY`, it goes in a hand-written SQL migration, and the CI audit fails the build when it is missing:

```sql
create function app.current_tenant_id() returns uuid
  language sql stable
  as $$ select nullif(current_setting('app.tenant_id', true), '')::uuid $$;

alter table product enable row level security;
alter table product force row level security;

create policy tenant_isolation on product
  as permissive for all to app_user, app_worker
  using (tenant_id = app.current_tenant_id())
  with check (tenant_id = app.current_tenant_id());
```

- With no tenant set, the function returns NULL, the comparison is never true, reads return zero rows and writes are rejected. That also covers the empty string a pooled connection holds after an earlier request’s transaction. Forgetting the wrapper fails closed.
- A restrictive policy is only ever added beside the permissive one, to narrow it. On its own it hides every row from everyone.
- The API connects as `app_user`: no `BYPASSRLS`, no DDL, owns nothing. Migrations log in as `app_migrate`, which inherits nothing and uses `SET ROLE app_owner` for schema changes, from a one-off container.
- The worker connects as `app_worker`, also without `BYPASSRLS`. It sees every tenant’s jobs through policies on the job table only, and runs each job in a transaction with that job’s tenant set. The few tasks that span tenants call `SECURITY DEFINER` functions owned by `app_xtenant`, a `BYPASSRLS` role nobody can log in as. Backups use `app_backup`, which can read everything and write nothing. The full role table is in Issue 2 above.
- Views use `security_invoker = true`, so they apply the caller’s policies, not the owner’s.
- Better Auth’s own tables (`user`, `session`, `organization`, `member`) are global and stay outside RLS; access to them goes only through Better Auth and the membership check.

**Connection pooling.** Start with the in-process `pg` pool (about 10 to 20 connections per api instance, sized from load tests). Every tenant request is one transaction with `set_config(..., true)`, and the setting ends with the transaction, so the next request on that connection starts with no tenant. The same held behind PgBouncer in transaction mode, where two different clients shared one server connection. Session-level `set_config(..., false)` and `SET` leaked tenant A’s rows to the next request in both setups, so a lint rule bans them. The cost is one extra round trip per request.

**Single-customer deployments** use exactly the same code: one `organization` row, `DEPLOYMENT_MODE=single`, the tenant id read from configuration instead of the hostname. RLS stays on, so a single-tenant install is not a different security model to test.

**Tests that must pass before any module ships**

- For every tenant-owned table, an automated test creates data in tenants A and B, then as A tries list, get by id, update and delete on B’s ids. All must return 404 or zero rows.
- A test runs a query with no tenant set, and another on a pooled connection that just served a tenant, and expects zero rows from both.
- A test tries to insert a row with another tenant’s id and expects the `with check` policy to reject it.
- Role tests: `app_user` cannot `SET ROLE`, create objects, disable RLS, drop policies or call the maintenance functions; `app_worker` cannot touch business tables without a tenant set.
- A CI audit query fails the build if any role outside the allowed list has `BYPASSRLS`, if a table with a `tenant_id` column lacks ENABLE, FORCE or a permissive policy, if a view lacks `security_invoker`, or if a `SECURITY DEFINER` function lacks a pinned `search_path`.

#### Issue 2: RLS, checked on a real database

The tenant rules hold on a real PostgreSQL once three faults in the first draft are fixed: all 33 checks passed on PostgreSQL 16.15 with PgBouncer 1.22, and the worker no longer needs `BYPASSRLS`.

**Problem.** The first draft would not have worked as written.

- It used a restrictive policy on its own. PostgreSQL grants rows only through permissive policies, so with restrictive policies alone nobody sees any row. Every tenant query would have returned nothing.
- It cast the setting with `current_setting('app.tenant_id', true)::uuid`. Once a transaction-local setting ends, that connection reads it back as an empty string, not NULL, and the cast fails with “invalid input syntax for type uuid”. Every pooled connection that had served a tenant would have broken.
- It left out `FORCE ROW LEVEL SECURITY` and gave the worker a `BYPASSRLS` role. Without FORCE, the table owner skips the policies, and so does every default view and `SECURITY DEFINER` function it owns. A bypass role for the worker means one missing filter in a job touches every shop.

**Recommendation.**

- One permissive policy per tenant table, for all commands, with `using` and `with check` on `tenant_id = app.current_tenant_id()`. That function returns `nullif(current_setting('app.tenant_id', true), '')::uuid`, so a missing and an empty setting both mean no tenant. A restrictive policy is added only beside the permissive one, to narrow it.
- `ENABLE` and `FORCE ROW LEVEL SECURITY` on every tenant table, all owned by `app_owner`, which nobody logs in as.
- The tenant is set only by `set_config('app.tenant_id', $1, true)` inside the request’s transaction. Session-level `set_config(..., false)` and `SET` are banned by a lint rule.
- Views are created with `security_invoker = true`.
- Six roles, each with its own credential:

| Role | Logs in | `BYPASSRLS` | Used by | Rights |
| --- | --- | --- | --- | --- |
| `app_owner` | no | no | nobody directly | owns the schema, tables, policies and views |
| `app_migrate` | yes, migration container only | no | one-off migration job | inherits nothing; `SET ROLE app_owner` for schema changes, `SET ROLE app_xtenant` for cross-tenant data backfills |
| `app_user` | yes, api container | no | API | read and write on tenant tables; no DDL; 40 connections at most |
| `app_worker` | yes, worker container | no | job worker | reads and locks every job row; other tables only with the job’s tenant set; runs the listed maintenance functions; 5 connections |
| `app_xtenant` | no | yes | nobody; owns the maintenance functions | rights only on the tables those functions touch |
| `app_backup` | yes, backup container | yes | `pg_dump` | reads everything through `pg_read_all_data`, writes nothing; 2 connections |

**How the worker is restricted.** I compared two designs. With a `BYPASSRLS` worker, a job query that forgets its tenant filter reads or changes every shop, on every table the worker can reach. The chosen design gives the worker no bypass. It sees every tenant’s jobs through extra policies on the job table only. It then runs each job in its own transaction with that job’s tenant set, so the same policies as the API apply. Work that really spans tenants, such as purging expired sessions or platform totals, goes through a short list of `SECURITY DEFINER` functions owned by `app_xtenant`, each with a pinned `search_path` and runnable by `app_worker` only. The worker’s database URL exists only in the worker service’s environment, and the backup credential only in the backup service’s. In production each login is allowed only from its own container network, with `scram-sha-256`; the spike used trust authentication, so that part is not tested yet.

**How it is tested.** The checks below run in CI against the real roles. A CI audit query also fails the build in six cases: a role other than `postgres`, `app_xtenant` or `app_backup` has `BYPASSRLS`; `app_xtenant` can log in or gains a member; a tenant table lacks ENABLE, FORCE, `app_owner` as owner or a permissive policy; a view lacks `security_invoker`; a `SECURITY DEFINER` function lacks a pinned `search_path` or can be run by `PUBLIC` or `app_user`; a runtime role owns objects or can create them. I planted four faults and it caught all four. A further CI step, not yet written, will read `docker compose config` and fail if the worker or backup credential shows up in the api service.

**Trade-offs.**

- Every request runs in a transaction and pays one extra round trip for `set_config`.
- Each cross-tenant task needs a migration that adds a reviewed function. That is slower than writing a query in the worker, and it keeps every bypass visible in review.
- Under FORCE, a data backfill run as `app_owner` updates 0 rows without any error. Migration authors switch to `app_xtenant` with a grant for that migration only, and migration tests compare row counts.
- RLS stops a query that forgot its tenant filter. It does not stop code that can run any SQL as `app_user`, because that code can set another tenant’s id itself. All queries stay parameterised, with no SQL built from input.
- Foreign-key and unique checks ignore RLS. Composite keys on `(tenant_id, id)` mean such a check can only match rows of the caller’s own tenant.
- PgBouncer in transaction mode works with this design. Named prepared statements need `max_prepared_statements` above 0; node-postgres uses unnamed statements unless a query is given a name.

**Evidence.** Spike on 17 Dec 2026, throwaway, on PostgreSQL 16.15 and PgBouncer 1.22.0 in transaction mode with one server connection, using node-postgres 8.23.1 with a pool of 2. Scripts, raw output and the audit are in the project files under `phase0-review/rls`. The behaviour matches the PostgreSQL manual pages for [CREATE POLICY](https://www.postgresql.org/docs/current/sql-createpolicy.html), [row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html), [set\_config](https://www.postgresql.org/docs/current/functions-admin.html) and [CREATE VIEW](https://www.postgresql.org/docs/current/sql-createview.html), and the [PgBouncer features page](https://www.pgbouncer.org/features.html).

| Check | Expected | Result |
| --- | --- | --- |
| Restrictive policy alone, tenant set | 0 rows | 0 rows |
| Permissive tenant policy, then a restrictive rule added | 5 of 10 rows, then 3 | 5, then 3 |
| Local setting, then COMMIT or ROLLBACK; next request on the same connection | setting gone, 0 rows | empty string, 0 rows, same backend |
| Insert with no tenant, or with another tenant’s id | rejected | “new row violates row-level security policy” |
| Update another tenant’s rows by id | 0 rows changed | 0 rows |
| Session-level `set_config`, next request sets nothing | leaks (the bug to avoid) | next request saw tenant A’s 10 rows |
| Old `::uuid` cast on a reused connection | error | “invalid input syntax for type uuid”; the `nullif` version returned NULL |
| Table owner with FORCE off, then on | all rows, then 0 | 20, then 0 |
| Migration as owner under FORCE: add column, index, check, then backfill | schema changes work, backfill touches 0 rows | as expected; as `app_xtenant` with a one-off grant, 20 rows |
| `app_user` tries 10 escalations: `SET ROLE`, `SET SESSION AUTHORIZATION`, `CREATE`, disable RLS, drop policy, grant itself `BYPASSRLS`, run a maintenance function | all denied | 10 of 10 denied |
| Worker: jobs with no tenant, then products under the job’s tenant | 3 jobs and 0 products, then 10 products | as expected |
| Worker: insert products, read sessions, `SET ROLE app_xtenant`, open a 6th connection | all refused | all refused |
| Worker runs the session purge function | 2 expired sessions deleted across both shops, 2 kept | as expected |
| `pg_dump` as `app_backup`, as `app_user`; `app_backup` deletes | 20 rows; refused; denied | as expected |
| PgBouncer: client 2 after client 1’s local setting, then after a session-level one | 0 rows, then a leak | 0 rows on the same server connection, then 10 leaked rows |
| Default view against a `security_invoker` view, FORCE off | default view leaks | 10 rows against 3; with FORCE the default view returns 0 |
| `EXPLAIN` as `app_user` on 100,020 products | index scan | index scan, tenant condition inside the index condition |
| CI audit with four planted faults | four flagged | all four flagged |


### As built: store host resolution (Phase 1b)

How a storefront request finds its tenant, as built for `GET /api/v1/store/storefront` and every later `/api/v1/store/*` route on a store host. Code: `apps/api/src/platform/tenancy/`, `packages/db/src/tenant-domain.ts`, migration `0007_tenant_domain`. Tests: `apps/api/test/store/storefront.test.ts`, `packages/db/test/tenant-domain.test.ts`. The on-demand TLS check, `GET /internal/tls/ask?domain=`, uses the same lookup (`tls-ask.controller.ts`, `test/security/tls-ask.test.ts`): 200 only for a verified store host, and only for a direct internal caller. Store routes on the api host (`X-Store-Id`) are not built yet and will use it too.

**Which host.** The api reads Express's `req.hostname`. That is the `Host` header, or `X-Forwarded-Host` when the connection comes from a trusted proxy: `trust proxy` is loopback, link-local and private addresses only (`configure-app.ts`). Caddy and the web server's SSR calls (which reach the api on its internal address and name the shopper's host in `X-Forwarded-Host`) run there; a client on the internet connects from a public address, so its `X-Forwarded-Host` is ignored. The host is lower-cased, its port and a trailing dot dropped, and it must be a plain DNS name. The dashboard host and the api host are never store hosts. In single mode only `STORE_HOST` is; in multi mode any other host may be, and `tenant_domain` decides.

**The table.** `tenant_domain (tenant_id, host, verified_at, created_at)` is a tenant table: primary key `(tenant_id, host)`, RLS enabled and forced, the usual `tenant_isolation` policy, owned by `app_owner`. `host` is unique across all tenants (a host serves one business) and checked to be a lower-case host name without a port. Only rows with `verified_at` set ever resolve. In single mode, the first-owner setup (`create-admin`) writes the `STORE_HOST` row, verified, in the same transaction that creates the business; in development `db:seed` does the same for `shop.localhost`.

**The lookup before a tenant is known.** The lookup runs before RLS can scope anything by tenant, so it was designed to read one row and nothing else, without a bypass role:

- A second PERMISSIVE policy on `tenant_domain`, `host_lookup`, `FOR SELECT TO app_user`, `USING (verified_at IS NOT NULL AND host = app.current_request_host())`. `app.current_request_host()` returns `nullif(current_setting('app.request_host', true), '')`, like `app.current_tenant_id()`.
- `resolveTenantByHost` opens a read-only transaction as `app_user`, sets only `app.request_host` with `set_config(..., true)` (transaction-local, bound parameter), never `app.tenant_id`, and selects `tenant_id` where `host` equals the normalised host.

Why that cannot leak another tenant's data:

- The comparison is equality on the exact host the request named, never a pattern, so the lookup sees at most one row: the row for a host the caller already knew. It learns only which business serves that host, which is what DNS already says, and the id never leaves the api: the response is the 404 or the store's own public data.
- With no tenant set, `tenant_isolation` on every tenant table compares with NULL, so every other row of `tenant_domain` and every row of every other tenant table stays invisible in that transaction. The policy is `FOR SELECT` only: an update or delete in that transaction changes 0 rows and an insert is rejected.
- The setting ends with the transaction, so a pooled connection goes back with no request host, as with the tenant setting.
- `app_worker` has no grant on the table and is not named in `host_lookup`.
- One known, accepted signal: the unique index on `host` ignores RLS (as every unique check does), so a business that tries to add a host another business already has gets a unique-key error. That says the host is taken, which DNS says anyway, and nothing else. The domain settings screen (later) should answer with a plain "host already in use".

The alternatives were weaker. A `SECURITY DEFINER` function owned by `app_xtenant` would bypass RLS for the whole function body, and the CI audit rightly refuses any such function that `app_user` can execute. A global table without `tenant_id` and RLS would let any `app_user` query list every business's domains.

The tests check, as `app_user`: a lookup sees exactly the named verified row (not the tenant's other hosts, not another tenant's); unverified, unknown, `%` and empty hosts see nothing; no row of `tenant_settings`, `audit_log` or `idempotency_key` is visible during a lookup; updates and deletes change nothing and inserts are refused; the pooled connection has no host or tenant afterwards; `app_worker` is refused; and over HTTP, store B's name, contact details, id and host never appear in store A's response, and an `X-Forwarded-Host` from an untrusted peer cannot switch the store.

**Cache.** Resolved hosts are cached in memory for 30 seconds, unknown hosts for 5 seconds, at most 1,000 entries (oldest dropped first). The cache holds only host to tenant id, the answer the database would give.

**After resolution.** An unknown host, a host that is not a store host, or (single mode) any host but `STORE_HOST` gets the same `404 NOT_FOUND` problem as an unknown route. A known host puts the tenant on the request (`@CurrentStore()`) and in the request context with `setRequestTenant`, so log lines carry it and `@Idempotent()` store routes keep their keys per store. Handlers then read through `TenantDb` with that tenant, under the normal `tenant_isolation` policies.

**Single mode.** The plan above says single mode reads the tenant id "from configuration instead of the hostname". As built it still goes through `tenant_domain`, with `STORE_HOST` as the only accepted host: one code path for both modes, and the row is also what the TLS `ask` check needs. The row is written by `create-admin`, not by the `migrate` step the self-hosting guide first described, because the business does not exist when the migrations run, and the migration role (`app_owner` under FORCE) cannot write tenant rows. Changing `STORE_HOST` later needs the new host added to `tenant_domain`; there is no command for that yet.
