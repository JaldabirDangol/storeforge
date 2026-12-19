import { Inject, Injectable } from '@nestjs/common';
import { createDb, rateLimit, uuidv7, type Db } from '@storeforge/db';
import { sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import type pg from 'pg';
import { PG_POOL } from '../db/index.js';
import { ProblemException } from '../http/index.js';

export interface RateLimitRule {
  /** Separates this limit's counters from every other one. */
  name: string;
  max: number;
  windowSeconds: number;
}

/**
 * Fixed-window counters in `app.rate_limit`, so a limit holds across api instances. The key is
 * stored as a SHA-256: it usually holds a client address.
 */
@Injectable()
export class RateLimitService {
  private readonly db: Db;

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
    this.db = createDb(pool);
  }

  /** Counts one request of `subject`; over the limit throws 429 with `retryAfterSeconds`. */
  async consume(
    rule: RateLimitRule,
    subject: string,
    setRetryAfter: (seconds: string) => void,
  ): Promise<void> {
    const key = `${rule.name}:${createHash('sha256').update(subject).digest('hex')}`;
    const now = Date.now();
    const windowStart = now - rule.windowSeconds * 1000;
    const [row] = await this.db
      .insert(rateLimit)
      .values({ id: uuidv7(), key, count: 1, lastRequest: now })
      .onConflictDoUpdate({
        target: rateLimit.key,
        set: {
          count: sql`case when ${rateLimit.lastRequest} <= ${windowStart} then 1 else ${rateLimit.count} + 1 end`,
          lastRequest: sql`case when ${rateLimit.lastRequest} <= ${windowStart} then ${now} else ${rateLimit.lastRequest} end`,
        },
      })
      .returning({ count: rateLimit.count, start: rateLimit.lastRequest });
    if (row!.count <= rule.max) return;
    setRetryAfter(
      String(Math.max(1, Math.ceil((row!.start + rule.windowSeconds * 1000 - now) / 1000))),
    );
    throw new ProblemException({
      status: 429,
      code: 'RATE_LIMITED',
      title: 'Too many requests',
      detail: 'Wait a moment and try again.',
    });
  }
}
