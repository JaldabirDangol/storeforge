# @storeforge/db

The database layer: PostgreSQL roles, the Drizzle schema, migrations, tenant-scoped access
(`TenantDb`) and the CI audit for row-level security. Design: Phase 0 architecture proposal,
Issue 1 (Drizzle 0.45.4 stable, core query builder only), Issue 2 and section 7 (RLS).

Pinned: `drizzle-orm` 0.45.4, `drizzle-kit` 0.31.11, `pg` 8.23.1. Use the core query builder
(select, insert, update, delete, transactions). Do not use relational queries (`db.query`,
`relations()`): 1.0 removes that API.

## Roles

`sql/000_roles.sql` creates them. A superuser runs it once per install, connected to the
application's database, before the migrations. It is idempotent: running it again resets
attributes, passwords and grants. Passwords come from psql variables, never from the file.

| Role | Logs in | BYPASSRLS | Used by | Rights |
| --- | --- | --- | --- | --- |
| `app_owner` | no | no | nobody directly | owns schema `app`, every table, policy and function |
| `app_migrate` | yes | no | migration job | inherits nothing; `SET ROLE app_owner` for schema changes, `SET ROLE app_xtenant` for cross-tenant backfills |
| `app_user` | yes (40) | no | API | read/write on tenant tables, no DDL, owns nothing |
| `app_worker` | yes (5) | no | job worker | only what its jobs need, always with a tenant set |
| `app_xtenant` | no | yes | nobody | will own the few reviewed cross-tenant `SECURITY DEFINER` functions |
| `app_backup` | yes (2) | yes | `pg_dump` | `pg_read_all_data`, writes nothing |

```sh
psql "$SUPERUSER_URL" -v ON_ERROR_STOP=1 \
  -v app_migrate_password="$APP_MIGRATE_PASSWORD" -v app_user_password="$APP_USER_PASSWORD" \
  -v app_worker_password="$APP_WORKER_PASSWORD" -v app_backup_password="$APP_BACKUP_PASSWORD" \
  -f sql/000_roles.sql
```

The passwords pass through `ALTER ROLE ... PASSWORD` inside the transaction; keep
`log_statement` below `ddl` while it runs, or they can reach the server log.

## Migrations

```sh
bun run build
MIGRATION_DATABASE_URL=postgres://app_migrate:...@host/db bun run db:migrate
# also apply the roles file first (superuser URL for the same database + the four APP_*_PASSWORD vars):
BOOTSTRAP_DATABASE_URL=postgres://postgres@host/db MIGRATION_DATABASE_URL=... bun run db:migrate
```

`src/migrate.ts` (`runMigrations`, `applyRoles`, `applyMigrations`) connects as `app_migrate`,
takes an advisory lock, runs `SET ROLE app_owner` and applies `migrations/` with Drizzle's
node-postgres migrator (bookkeeping in `drizzle.__drizzle_migrations`). Every object is therefore
owned by `app_owner`. Pending migrations run in one transaction.

| Migration | Kind |
| --- | --- |
| `0000_schema_and_organization` | generated: schema `app`, `organization` |
| `0001_tenant_context_functions` | hand-written: `app.current_tenant_id()`, `app.current_user_id()`, schema and organization grants |
| `0002_tenant_settings_and_audit_log` | generated: tables, ENABLE RLS, `tenant_isolation` policies |
| `0003_force_rls_and_grants` | hand-written: FORCE RLS and grants (drizzle-kit emits neither) |
| `0004_staff_auth` | generated, plus hand-written grants at the end: Better Auth's staff tables (`user`, `session`, `account`, `verification`, `member`, `invitation`, `rate_limit`) and `organization.logo`/`metadata`. Global tables, no RLS; only `app_user` gets rights |
| `0005_idempotency_key` | generated table, ENABLE RLS and policy, then hand-written FORCE and `app_user` grants in the same file |
| `0006_outbox` | generated table, ENABLE RLS and four policies, then hand-written FORCE, `app_user` INSERT and `app_worker` SELECT plus column-level UPDATE |
| `0007_tenant_domain` | hand-written `app.current_request_host()` first, then generated: `tenant_domain` with its `tenant_isolation` and `host_lookup` policies, `tenant_settings.contact_email`/`contact_phone`; hand-written FORCE and `app_user` grants at the end. |
| `0008_storefront_extras` | generated: `tenant_settings.promo_text`, `returns_url`, `social_links` (jsonb array, at most 6) with checks; covered by the existing table grants |
| `0009_catalog` | generated: `category`, `product`, `product_option`, `product_option_value`, `product_variant`, `variant_option_value`, `product_category` with composite tenant foreign keys and checks (the unique indexes the composite keys point at are moved ahead of the foreign keys by hand); hand-written FORCE and `app_user` grants at the end. See [database.md](../../docs/architecture/database.md#catalog-api-built-in-phase-2-roadmap-task-16) |
| `0011_inventory` | generated: `inventory_level` and `inventory_movement` with composite tenant foreign keys to `product_variant` (cascade) and checks; hand-written FORCE, `app_user` read/write on the level and SELECT/INSERT only on the ledger. Numbered 0011 because 0010 belongs to a parallel task. See [database.md](../../docs/architecture/database.md#inventory-api-built-in-phase-2-roadmap-task-18) |
| `0012_store_settings` | generated, plus hand-written FORCE and `app_user` grants: `storefront_theme` (one row per tenant: `logo_ref`, `brand_color`, `heading_font`, `version`), `shipping_zone` and `shipping_rate` (composite tenant foreign key, rates cascade with their zone), and `tenant_settings.bank_transfer_instructions` and `version`. Numbered 0012 to leave 0010 and 0011 to the media and inventory work |
| `0013_cart` | generated: `cart` and `cart_item` with composite tenant foreign keys and checks; hand-edited `ON DELETE SET NULL (variant_id)`, then FORCE and `app_user` grants. See [database.md](../../docs/architecture/database.md#cart-api-built-in-phase-2-roadmap-task-20) |
| `0015_shopper_accounts` | generated: `customer`, `customer_session`, `customer_token` and the `shopper-code` outbox kind; hand-written FORCE and `app_user` SELECT/INSERT/UPDATE at the end. Numbered 0015 because 0013 and 0014 belong to parallel tasks |
| `0017_audit_log_ip` | generated: `audit_log.ip` (client address of the request that wrote the row). Numbered 0017 to leave room for the parallel tasks |
| `0026_order_mail` | generated: the seven order mail kinds added to `outbox_kind_check` (tenant rows only). Numbered 0026 after its roadmap task, to leave room for the parallel Phase 2 tasks |
| `0047_support` | generated: the support tables and the `resolved` payment attempt status; hand-written FORCE, `app_user` grants and the `app_worker` grant that prunes `rate_limit` |

Under FORCE, a data backfill run as `app_owner` silently updates 0 rows. Cross-tenant backfills
run as `app_xtenant` with a grant made for that migration only.

## The TenantDb rule

Code that touches tenant tables gets a `TenantDb`, never the raw client:

```ts
import { createTenantDb, tenantSettings } from '@storeforge/db';

const tenantDb = createTenantDb(pool); // pool connects as app_user
const rows = await tenantDb.run({ tenantId, userId }, (tx) => tx.select().from(tenantSettings));
```

`run` opens a transaction and calls
`select set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)` with bound
parameters, then your callback. The setting is transaction-local and ends at commit or rollback,
so the pooled connection goes back with no tenant. Ids must be UUIDs or `run` throws before
touching the database.

**Never set the tenant at session level** (`set_config(..., false)` or `SET app.tenant_id`).
On a pooled connection, or behind PgBouncer, that leaks one tenant's rows to the next request.
The shared ESLint preset bans both.

With no tenant set, `app.current_tenant_id()` is NULL (also for the empty string a reused
connection holds), so reads return zero rows and writes are rejected: forgetting the wrapper
fails closed. `createDb(pool)` is unscoped and is for platform/global tables only
(`organization` and Better Auth's staff tables).

RLS stops a query that forgot its tenant filter; it does not stop code that can run arbitrary SQL
as `app_user`. Keep every query parameterised.

## Adding a tenant table

1. Define it with `tenantTable` (adds `tenant_id uuid not null` referencing `organization`,
   `.enableRLS()` and the PERMISSIVE `tenant_isolation` policy for app_user and app_worker):

   ```ts
   export const product = tenantTable(
     'product',
     { id: uuid('id').notNull().$defaultFn(() => uuidv7()), title: text('title').notNull() },
     (t) => [primaryKey({ name: 'product_pkey', columns: [t.tenantId, t.id] })],
   );
   ```

   Primary keys are UUIDv7 made in app code (`uuidv7()`; PostgreSQL 16/17 lack `uuidv7()`).
   Use `(tenant_id, id)` keys and composite foreign keys between tenant tables. Export it from
   `src/schema/index.ts`.
2. `bun run db:generate` (drizzle-kit writes the table, ENABLE RLS and the policy).
3. `bunx drizzle-kit generate --custom --name <table>_force_rls` and write
   `ALTER TABLE app.<table> FORCE ROW LEVEL SECURITY;` plus the table's grants to
   `app_user`/`app_worker`.
4. Add a test that tenant A cannot list, get, update or delete tenant B rows, and that a row with
   another tenant's id is rejected. A restrictive policy may narrow the permissive one, never
   replace it: alone it hides every row.

## Store host lookup

Store requests name a host, not a tenant, so the api must read `tenant_domain` before any tenant is
set. `resolveTenantByHost(db, host)` (`src/tenant-domain.ts`) does it without a bypass role: in one
read-only transaction it sets only `app.request_host` (transaction-local, bound parameter) and
selects the row with that host. The `host_lookup` policy (SELECT only, `app_user` only) shows a
row only when it is verified and its host equals that setting, so the lookup can see exactly the
one row for the host it was given; `tenant_isolation` still sees no tenant, so every other tenant
row stays hidden. `addVerifiedStoreHost(tx, ...)` adds a host inside a tenant transaction; a host
belongs to one business (`tenant_domain_host_key`). Tests: `test/tenant-domain.test.ts`.

## Development seed

`src/seed.ts` (`@storeforge/db/seed`) holds the sample business and `seedSampleStore`, which fills
in its settings and store host as `app_user`. It refuses to run with `NODE_ENV=production`. The
business and its owner are created by the api's first-owner setup, so the command is the api's:
`bun run db:seed` at the repository root (see docs/development/workflow.md).

## Idempotency keys

`src/idempotency.ts`: `claimIdempotencyKey`, `completeIdempotencyKey` and `releaseIdempotencyKey` on
`app.idempotency_key`, each called inside `TenantDb.run`. The current time is a parameter, so expiry
(24 hours) and the abandoned-claim lock (5 minutes) are tested without waiting. Expired rows are
ignored and overwritten by the next claim; nothing purges them yet (that will be a reviewed
cross-tenant function for the worker).

## Outbox

`app.outbox` is the transactional outbox for mail; `src/outbox.ts` has `enqueueOutbox` (api),
and `claimOutbox`, `markOutboxSent` and `markOutboxFailed` (worker). The time is a parameter, as
for idempotency keys.

- **Tenant mail** (invitations, later order mail) has `tenant_id` set and is written inside
  `TenantDb.run` for that tenant, like any tenant row.
- **Platform mail** (staff email verification and password reset: staff are global users) has
  `tenant_id` NULL. The `outbox_platform_insert` policy lets `app_user` insert it with no tenant
  set. A check constraint ties each kind to one of the two.
- RLS is enabled and forced. `app_user` has INSERT only: it reads no outbox row, its own tenant's
  included. `app_worker` sees and updates every row through two policies on this table only (the
  job table rule of the multi-tenancy design) and may update only the delivery columns, so it
  cannot insert, delete, or move a row to another tenant. It still sees no business table
  without a tenant set.
- The worker claims with one `UPDATE ... WHERE id IN (SELECT ... FOR UPDATE SKIP LOCKED)` that
  sets `status = 'sending'`, counts the attempt and sets a lease (`locked_until`); the claim
  commits at once, so no transaction is open while mail is sent. A row whose lease ran out is
  claimed again (delivery is at least once). The attempt count fences an outdated claim out.
- When a row is sent or given up (`dead`), its payload (address and one-time link) is cleared;
  `last_error` holds the redacted reason. Nothing purges old rows yet (that will be a reviewed
  `app_xtenant` function or a worker DELETE policy limited to finished rows).

## CI audit

`sql/audit.sql`: six queries that must each return zero rows (unexpected BYPASSRLS roles,
`app_owner`/`app_xtenant` login or members, tenant tables without ENABLE + FORCE + `app_owner` +
a permissive policy, views without `security_invoker`, unsafe `SECURITY DEFINER` functions,
runtime roles that own or can create objects). `node dist/audit.js` (`bun run db:audit`, URL from
`AUDIT_DATABASE_URL` or `MIGRATION_DATABASE_URL`) exits 1 when any row comes back; the tests run it
too.

## Tests

`bun run test` needs a PostgreSQL superuser at `TEST_DATABASE_ADMIN_URL` (default
`postgres://postgres@127.0.0.1:5432/postgres`). It creates a fresh `sf_db_test_*` database, applies
the roles file and the migrations, runs the isolation, role and audit tests as the real roles,
and drops the database. Roles are cluster-wide and are left in place; their test passwords come
from `TEST_APP_{MIGRATE,USER,WORKER,BACKUP}_PASSWORD` (defaults `test-app-*`). Use a dedicated
test cluster, never one that holds real data.
