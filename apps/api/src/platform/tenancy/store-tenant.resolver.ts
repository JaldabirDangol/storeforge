import { Inject, Injectable } from '@nestjs/common';
import { createDb, resolveTenantByHost, type Db } from '@storeforge/db';
import type pg from 'pg';
import { PG_POOL } from '../db/index.js';

/** How long a resolved host is cached. A domain moving between businesses is rare and manual. */
export const STORE_HOST_TTL_MS = 30_000;
/** Unknown hosts are cached briefly, so a scanner cycling one bad host costs one query per 5 s. */
export const UNKNOWN_STORE_HOST_TTL_MS = 5_000;
/** Bounds memory when many different unknown hosts arrive (multi mode). */
export const STORE_HOST_CACHE_MAX = 1_000;

export const STORE_HOST_CLOCK = Symbol('STORE_HOST_CLOCK');
export type StoreHostClock = () => number;

/**
 * Store host to tenant id, through `tenant_domain` (architecture overview, "Tenant resolution
 * per request", step 2: "cached in memory with a short TTL"). The lookup itself is
 * `resolveTenantByHost` in @storeforge/db: a read-only transaction that can see only the
 * verified `tenant_domain` row for the host it names (policy `host_lookup`).
 *
 * The cache maps a normalised host to its tenant id or to "unknown". It holds no tenant data,
 * only the mapping the database would return for the same host.
 */
@Injectable()
export class StoreTenantResolver {
  private readonly db: Db;
  private readonly cache = new Map<string, { tenantId: string | null; expiresAt: number }>();

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    @Inject(STORE_HOST_CLOCK) private readonly now: StoreHostClock,
  ) {
    this.db = createDb(pool);
  }

  /** The tenant id of a normalised store host, or null when no verified row names it. */
  async resolve(host: string): Promise<string | null> {
    const now = this.now();
    const hit = this.cache.get(host);
    if (hit && hit.expiresAt > now) return hit.tenantId;

    const tenantId = await resolveTenantByHost(this.db, host);
    this.cache.delete(host);
    if (this.cache.size >= STORE_HOST_CACHE_MAX) {
      // Maps iterate in insertion order: drop the oldest entry.
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(host, {
      tenantId,
      expiresAt: now + (tenantId ? STORE_HOST_TTL_MS : UNKNOWN_STORE_HOST_TTL_MS),
    });
    return tenantId;
  }

  /** Forgets every cached host (tests, and later the domain settings screen after a change). */
  clear(): void {
    this.cache.clear();
  }
}
