import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { tenantDomain } from './schema/index.js';
import type { Db, TenantTx } from './tenant-db.js';

/** A DNS host name as `tenant_domain.host` stores it: lower-case, no port, no trailing dot. */
const HOST_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;

/**
 * The host in the form `tenant_domain` stores it, or null when it cannot be a store host
 * (empty, too long, an IP literal with brackets, a port, odd characters). Lower-cases and drops
 * one trailing dot. Callers strip the port first (Express's `req.hostname` already does).
 */
export function normalizeStoreHost(raw: string | undefined | null): string | null {
  if (typeof raw !== 'string') return null;
  let host = raw.trim().toLowerCase();
  if (host.endsWith('.')) host = host.slice(0, -1);
  if (host.length === 0 || host.length > 253 || !HOST_PATTERN.test(host)) return null;
  return host;
}

/**
 * Finds the business a store host belongs to, before any tenant is known.
 *
 * Runs one read-only transaction on the unscoped client (app_user) that sets only
 * `app.request_host`, transaction-locally, to the normalised host, and never sets
 * `app.tenant_id`. Under FORCE ROW LEVEL SECURITY that transaction can see exactly one row of
 * one table: the verified `tenant_domain` row whose host equals the setting (policy
 * `host_lookup`). Every other tenant row, of this table or any other, stays invisible because
 * `tenant_isolation` compares with a NULL tenant. The setting ends with the transaction, so the
 * pooled connection goes back clean. Returns the tenant id, or null for an unknown or unverified
 * host.
 */
export async function resolveTenantByHost(db: Db, rawHost: string): Promise<string | null> {
  const host = normalizeStoreHost(rawHost);
  if (!host) return null;
  return db.transaction(
    async (tx) => {
      await tx.execute(sql`select set_config('app.request_host', ${host}, true)`);
      const rows = await tx
        .select({ tenantId: tenantDomain.tenantId })
        .from(tenantDomain)
        .where(and(eq(tenantDomain.host, host), isNotNull(tenantDomain.verifiedAt)))
        .limit(1);
      return rows[0]?.tenantId ?? null;
    },
    { accessMode: 'read only' },
  );
}

/**
 * Records `host` as a verified store host of the transaction's tenant. Call inside
 * `TenantDb.run` (or another transaction that set `app.tenant_id`); RLS rejects anything else.
 * Idempotent for the same tenant. A host that already belongs to another business fails on
 * `tenant_domain_host_key`: a host never moves between businesses silently.
 */
export async function addVerifiedStoreHost(
  tx: TenantTx,
  input: { tenantId: string; host: string; now?: Date },
): Promise<void> {
  const host = normalizeStoreHost(input.host);
  if (!host) throw new Error('not a valid store host name');
  const now = input.now ?? new Date();
  await tx
    .insert(tenantDomain)
    .values({ tenantId: input.tenantId, host, verifiedAt: now })
    .onConflictDoUpdate({
      target: [tenantDomain.tenantId, tenantDomain.host],
      set: { verifiedAt: sql`coalesce(${tenantDomain.verifiedAt}, excluded.verified_at)` },
    });
}
