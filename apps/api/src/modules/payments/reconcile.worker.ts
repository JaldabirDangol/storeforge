import { Logger, type LoggerService } from '@nestjs/common';
import { createDb, organization } from '@storeforge/db';
import type pg from 'pg';
import { describeFailure } from '../../platform/mail/index.js';
import { RECONCILE_PATH } from './reconcile-path.js';

const EVERY_MS = 60_000;
/** One store's round: a batch of provider calls, each of at most 10 s. */
const TIMEOUT_MS = 120_000;

/**
 * Runs in the worker: asks the api, store by store, to reconcile online payments. One store's
 * failure does not keep the others waiting, and a missed round is caught up by the next.
 */
export class PaymentsReconciler {
  private readonly db;
  private stopping = false;
  private readonly abort = new AbortController();
  private wake: (() => void) | undefined;
  private loop: Promise<void> | undefined;

  constructor(
    pool: pg.Pool,
    private readonly apiUrl: string,
    private readonly logger: Pick<LoggerService, 'log' | 'error'> = new Logger('Payments'),
  ) {
    this.db = createDb(pool);
  }

  start(): void {
    this.loop ??= this.run();
  }

  async stop(): Promise<void> {
    this.stopping = true;
    this.abort.abort();
    this.wake?.();
    await this.loop;
  }

  async runOnce(): Promise<void> {
    const stores = await this.db.select({ id: organization.id }).from(organization);
    for (const { id } of stores) {
      if (this.stopping) return;
      try {
        const res = await fetch(new URL(`/${RECONCILE_PATH}`, this.apiUrl), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ tenantId: id }),
          signal: AbortSignal.any([this.abort.signal, AbortSignal.timeout(TIMEOUT_MS)]),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        await res.arrayBuffer();
      } catch (err) {
        if (this.stopping) return;
        const error = describeFailure(err, []);
        this.logger.error({ msg: 'payment reconciliation failed', tenantId: id, error });
      }
    }
  }

  private async run(): Promise<void> {
    while (!this.stopping) {
      try {
        await this.runOnce();
      } catch (err) {
        this.logger.error({ msg: 'payment round failed', error: describeFailure(err, []) });
      }
      if (!this.stopping) await this.sleep(EVERY_MS);
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(done, ms);
      function done(): void {
        clearTimeout(timer);
        resolve();
      }
      this.wake = done;
    });
  }
}
