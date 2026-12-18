import { sql } from 'drizzle-orm';
import { pgRole, pgSchema } from 'drizzle-orm/pg-core';

/**
 * Every table lives in the `app` schema, owned by `app_owner`.
 * The schema itself is created by migration 0000 (drizzle-kit), run as app_owner.
 */
export const app = pgSchema('app');

/**
 * Database roles. They are created by `sql/000_roles.sql` (run once per install by a superuser),
 * never by drizzle-kit, hence `.existing()`.
 */
export const appUser = pgRole('app_user').existing();
export const appWorker = pgRole('app_worker').existing();

/** SQL for the current transaction's tenant: NULL when none is set (missing or empty setting). */
export const currentTenantId = sql`app.current_tenant_id()`;
/** SQL for the current transaction's acting user: NULL when none is set. */
export const currentUserId = sql`app.current_user_id()`;
