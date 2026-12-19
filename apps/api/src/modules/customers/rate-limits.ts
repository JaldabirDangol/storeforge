import { Inject, Injectable } from '@nestjs/common';
import { createDb, rateLimit, uuidv7, type Db } from '@storeforge/db';
import { eq, sql } from 'drizzle-orm';
import type pg from 'pg';
import { PG_POOL } from '../../platform/db/index.js';
import { ShopperClock } from './clock.js';
import type { RateRule } from './limits.js';

export interface RateResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

/**
 * Fixed-window counters in the shared `app.rate_limit` table, so every api instance sees the
 * same count. Keys name the store and a keyed digest, never an address. Each step is one atomic
 * upsert, so concurrent requests cannot slip past a limit.
 */
@Injectable()
export class ShopperRateLimits {
  private readonly db: Db;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly clock: ShopperClock,
  ) {
    this.db = createDb(pool);
  }

  async consume(key: string, rule: RateRule): Promise<RateResult> {
    const now = this.clock.now();
    const windowStart = now - rule.windowSeconds * 1000;
    const rows = await this.db
      .insert(rateLimit)
      .values({ id: uuidv7(), key, count: 1, lastRequest: now })
      .onConflictDoUpdate({
        target: rateLimit.key,
        set: {
          count: sql`case when ${rateLimit.lastRequest} <= ${windowStart} then 1 else ${rateLimit.count} + 1 end`,
          // `last_request` holds the start of the window here.
          lastRequest: sql`case when ${rateLimit.lastRequest} <= ${windowStart} then ${now} else ${rateLimit.lastRequest} end`,
        },
      })
      .returning({ count: rateLimit.count, start: rateLimit.lastRequest });
    const { count, start } = rows[0]!;
    return {
      allowed: count <= rule.max,
      retryAfterSeconds: Math.max(1, Math.ceil((start + rule.windowSeconds * 1000 - now) / 1000)),
    };
  }

  async reset(key: string): Promise<void> {
    await this.db.delete(rateLimit).where(eq(rateLimit.key, key));
  }
}
