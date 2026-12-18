import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type pg from 'pg';
import { isUuid } from './uuidv7.js';

/** A Drizzle database on node-postgres, core query builder only (no relational queries). */
export type Db = NodePgDatabase;
/** The transaction handed to TenantDb.run callbacks. */
export type TenantTx = Parameters<Parameters<Db['transaction']>[0]>[0];

export interface TenantContext {
  /** The tenant (organization id). Must be a UUID. */
  tenantId: string;
  /** The acting staff user, if any. Must be a UUID when given. */
  userId?: string | undefined;
}

export interface TenantDb {
  /**
   * Runs `fn` in one transaction with the tenant (and user) set transaction-locally:
   * `set_config('app.tenant_id', $1, true)`. The setting ends with the transaction, so the
   * pooled connection goes back with no tenant. The RLS policies do the filtering.
   */
  run<T>(ctx: TenantContext, fn: (tx: TenantTx) => Promise<T>): Promise<T>;
}

export class InvalidTenantContextError extends Error {
  override name = 'InvalidTenantContextError';
}

/**
 * The only way application code touches tenant tables. Never set app.tenant_id at session
 * level (set_config(..., false) or SET): that leaks the tenant to the next request that
 * borrows the connection.
 */
export function createTenantDb(pool: pg.Pool): TenantDb {
  const db = drizzle({ client: pool });
  return {
    async run<T>(ctx: TenantContext, fn: (tx: TenantTx) => Promise<T>): Promise<T> {
      if (!isUuid(ctx.tenantId)) {
        throw new InvalidTenantContextError('tenantId must be a UUID');
      }
      if (ctx.userId !== undefined && !isUuid(ctx.userId)) {
        throw new InvalidTenantContextError('userId must be a UUID');
      }
      const userId = ctx.userId ?? '';
      return db.transaction(async (tx) => {
        await tx.execute(
          sql`select set_config('app.tenant_id', ${ctx.tenantId}, true), set_config('app.user_id', ${userId}, true)`,
        );
        return fn(tx);
      });
    },
  };
}

/**
 * Unscoped database access, for platform/global tables only (organization, and later Better
 * Auth's tables). Tenant tables read through it return no rows and reject writes, because no
 * tenant is set; use createTenantDb for them.
 */
export function createDb(pool: pg.Pool): Db {
  return drizzle({ client: pool });
}
