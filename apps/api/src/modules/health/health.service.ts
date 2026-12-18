import { Inject, Injectable, Logger } from '@nestjs/common';
import type { HealthStatus } from '@storeforge/contracts';
import type pg from 'pg';
import { PG_POOL } from '../../platform/db/index.js';
import { ProblemException } from '../../platform/http/index.js';

/** Public facade of the health module. */
@Injectable()
export class HealthService {
  private readonly logger = new Logger('Health');

  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  live(): HealthStatus {
    return { status: 'ok' };
  }

  /**
   * Ready when the database answers `select 1`.
   * TODO(phase 1b): also check that migrations are current once @storeforge/db
   * exposes its migration state.
   */
  async ready(): Promise<HealthStatus> {
    try {
      await this.pool.query('select 1');
    } catch (err) {
      // The reason goes to the log only; connection strings and hosts stay private.
      this.logger.warn(
        `Readiness check failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw new ProblemException({
        status: 503,
        code: 'NOT_READY',
        title: 'Service not ready',
        detail: 'The database is not reachable.',
      });
    }
    return { status: 'ok', checks: { database: 'ok' } };
  }
}
