import { sql } from 'drizzle-orm';
import { pgPolicy, uuid } from 'drizzle-orm/pg-core';
import type { PgColumnBuilderBase, PgTableExtraConfigValue } from 'drizzle-orm/pg-core';
import type { BuildExtraConfigColumns } from 'drizzle-orm/column-builder';
import { app, appUser, appWorker } from './app.js';
import { organization } from './organization.js';

/** `tenant_id uuid not null references app.organization(id)`. A new builder on every call. */
export const tenantIdColumn = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => organization.id);

/**
 * The one PERMISSIVE policy every tenant table gets. A restrictive policy may be added beside it
 * to narrow access further, never instead of it (a restrictive policy alone hides every row).
 */
export const tenantIsolationPolicy = () =>
  pgPolicy('tenant_isolation', {
    as: 'permissive',
    for: 'all',
    to: [appUser, appWorker],
    using: sql`tenant_id = app.current_tenant_id()`,
    withCheck: sql`tenant_id = app.current_tenant_id()`,
  });

type TenantColumns<TColumns> = { tenantId: ReturnType<typeof tenantIdColumn> } & TColumns;

/**
 * Defines a tenant-owned table in the `app` schema with:
 * - `tenant_id uuid not null` referencing `app.organization(id)` (as the `tenantId` column),
 * - row-level security enabled,
 * - the permissive `tenant_isolation` policy for app_user and app_worker.
 *
 * drizzle-kit does not emit FORCE ROW LEVEL SECURITY or grants: add both for the new table in a
 * custom migration (`bun run db:generate --custom`). The CI audit fails if FORCE is missing.
 */
export function tenantTable<
  TName extends string,
  TColumns extends Record<string, PgColumnBuilderBase>,
>(
  name: TName,
  columns: TColumns,
  extraConfig?: (
    self: BuildExtraConfigColumns<TName, TenantColumns<TColumns>, 'pg'>,
  ) => PgTableExtraConfigValue[],
) {
  const allColumns = { tenantId: tenantIdColumn(), ...columns } as TenantColumns<TColumns>;
  return app
    .table(name, allColumns, (self) => [...(extraConfig?.(self) ?? []), tenantIsolationPolicy()])
    .enableRLS();
}
