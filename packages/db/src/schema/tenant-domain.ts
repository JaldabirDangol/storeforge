import { sql } from 'drizzle-orm';
import { check, pgPolicy, primaryKey, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { appUser } from './app.js';
import { tenantTable } from './tenant-table.js';

/**
 * The host names a business's storefront answers on: in single mode `STORE_HOST`, later hosted
 * store subdomains and merchant custom domains. A host belongs to exactly one business
 * (`tenant_domain_host_key`). Hosts are stored lower-case, without a port or trailing dot.
 *
 * Store requests arrive before any tenant is known, so the api has to read this table to find
 * the tenant. Besides the usual `tenant_isolation` policy, a second PERMISSIVE policy,
 * `host_lookup`, lets `app_user` SELECT a row only when its host equals the transaction-local
 * `app.request_host` setting and the row is verified. A lookup sets that one setting (never
 * `app.tenant_id`), so it can read the single row for the host it was given and nothing else:
 * no other domain row, and no row of any other tenant table, whose policies still see no tenant.
 * See `src/tenant-domain.ts` and docs/architecture/multi-tenancy.md ("Store host resolution").
 */
export const tenantDomain = tenantTable(
  'tenant_domain',
  {
    host: text('host').notNull(),
    /** Set once the business has proven it controls the host. Unverified hosts never resolve. */
    verifiedAt: timestamp('verified_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'tenant_domain_pkey', columns: [t.tenantId, t.host] }),
    // One business per host, across all tenants; also the index the host lookup uses.
    uniqueIndex('tenant_domain_host_key').on(t.host),
    check(
      'tenant_domain_host_check',
      sql`${t.host} ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$' AND char_length(${t.host}) <= 253`,
    ),
    pgPolicy('host_lookup', {
      as: 'permissive',
      for: 'select',
      to: [appUser],
      using: sql`verified_at IS NOT NULL AND host = app.current_request_host()`,
    }),
  ],
);
