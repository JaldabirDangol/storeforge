import { Logger, type LoggerService } from '@nestjs/common';
import { createDb, rateLimit } from '@storeforge/db';
import { lt } from 'drizzle-orm';
import type pg from 'pg';
import { describeFailure } from '../mail/index.js';

/** Longer than every window a limit uses (a day at most), so a live counter is never removed. */
export const RATE_LIMIT_KEEP_MS = 2 * 86_400_000;
const EVERY_MS = 3_600_000;

/** Runs in the worker: removes rate limit counters whose window ended long ago. */
export class RateLimitPruner {
  private readonly db;
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<unknown> = Promise.resolve();

  constructor(
    pool: pg.Pool,
    private readonly logger: Pick<LoggerService, 'error'> = new Logger('RateLimit'),
  ) {
    this.db = createDb(pool);
  }

  start(): void {
    if (this.timer) return;
    const round = () => {
      this.running = this.runOnce().catch((err: unknown) =>
        this.logger.error({ msg: 'rate limit pruning failed', error: describeFailure(err, []) }),
      );
    };
    round();
    this.timer = setInterval(round, EVERY_MS);
  }

  async stop(): Promise<void> {
    clearInterval(this.timer);
    await this.running;
  }

  async runOnce(now = Date.now()): Promise<void> {
    await this.db.delete(rateLimit).where(lt(rateLimit.lastRequest, now - RATE_LIMIT_KEEP_MS));
  }
}
