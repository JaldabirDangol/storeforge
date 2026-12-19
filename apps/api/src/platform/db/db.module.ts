import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import pg from 'pg';
import { APP_CONFIG, type AppConfig } from '../config/index.js';

/** Injection token for the shared `pg` connection pool. */
export const PG_POOL = Symbol('PG_POOL');

const logger = new Logger('Database');

/**
 * The server cancels any api statement that runs longer than this (threat model, expensive
 * queries). Set on the api's and the worker's connections only: migrations and backups connect
 * on their own and may take longer.
 */
export const API_STATEMENT_TIMEOUT_MS = 10_000;

export function createPool(config: Pick<AppConfig, 'databaseUrl'>): pg.Pool {
  const pool = new pg.Pool({
    connectionString: config.databaseUrl,
    application_name: 'storeforge-api',
    max: 10,
    statement_timeout: API_STATEMENT_TIMEOUT_MS,
    // Fail a readiness probe quickly instead of hanging when the database is down.
    connectionTimeoutMillis: 3_000,
    idleTimeoutMillis: 30_000,
  });
  // An idle client that loses its connection emits 'error' on the pool; without a
  // listener Node would crash the process. Log it and let the pool replace the client.
  pool.on('error', (err) => logger.error(`Idle database client error: ${err.message}`));
  return pool;
}

/**
 * Owns the one `pg` pool per process. The pool connects lazily, so creating the
 * app (for example to emit the OpenAPI document) needs no database.
 *
 * TODO(phase 1b, TenantDb): once `@storeforge/db` lands, provide its `TenantDb`
 * here, built on this pool, so every tenant query runs inside a transaction that
 * sets `app.tenant_id` with set_config(..., true). Only apps/api imports
 * `@storeforge/db`; modules get TenantDb, never the raw pool.
 */
@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => createPool(config),
    },
  ],
  exports: [PG_POOL],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  async onApplicationShutdown(): Promise<void> {
    if (!this.pool.ended) {
      await this.pool.end();
    }
  }
}
