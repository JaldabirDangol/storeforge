import { Logger } from '@nestjs/common';
import { createDb } from '@storeforge/db';
import pg from 'pg';
import { createPushDelivery, renderOutboxMail } from './modules/notifications/index.js';
import { PaymentsReconciler } from './modules/payments/reconcile.worker.js';
import { SignalsWorker } from './modules/recommendations/index.js';
import { ConfigError, loadWorkerConfig, type WorkerConfig } from './platform/config/index.js';
import { JsonLogger } from './platform/logging/index.js';
import {
  captureLogEntry,
  flushMonitoring,
  initMonitoring,
  installCrashReporting,
} from './platform/monitoring/index.js';
import { RateLimitPruner } from './platform/rate-limit/prune.worker.js';
import { createPushClient } from './platform/push/index.js';
import { createSmsSender } from './platform/sms/index.js';
import { OutboxWorker, createSmtpTransport, describeFailure } from './platform/mail/index.js';

/**
 * Background worker entry (same image as the api, `node dist/worker.js`). It connects as
 * app_worker (its DATABASE_URL) and delivers the outbox: staff and shopper auth mail, and the
 * shopper's order mail (rendered by the notifications module from the order copied into the row).
 * It also keeps the figures behind the recommendations up to date, and once a minute has the
 * api reconcile online payments. Once an hour it removes expired rate limit counters.
 * SIGTERM or SIGINT lets the mail being sent finish, hands the rest of its batch back to the
 * queue, closes the SMTP and database connections and exits 0.
 */
Logger.overrideLogger(new JsonLogger({ report: captureLogEntry }));
const logger = new Logger('Worker');

/** Docker sends SIGKILL 10 s after SIGTERM; leave before that. Unfinished claims expire anyway. */
const STOP_TIMEOUT_MS = 8_000;

function createWorkerPool(config: Pick<WorkerConfig, 'databaseUrl'>): pg.Pool {
  const pool = new pg.Pool({
    connectionString: config.databaseUrl,
    application_name: 'storeforge-worker',
    // app_worker may open 5 connections; two loops need one each at a time.
    max: 2,
    // The api's limit is 10 s (platform/db); background jobs get longer.
    statement_timeout: 30_000,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
  });
  pool.on('error', (err) =>
    logger.error({ msg: 'idle database client error', error: describeFailure(err, []) }),
  );
  return pool;
}

function main(): void {
  let config: WorkerConfig;
  try {
    config = loadWorkerConfig();
  } catch (err) {
    console.error(err instanceof ConfigError ? err.message : err);
    process.exit(1);
  }
  initMonitoring(config.monitoring, 'worker');
  installCrashReporting((err) =>
    logger.log({ msg: 'worker crashed', error: describeFailure(err, []) }),
  );

  const pool = createWorkerPool(config);
  const transport = createSmtpTransport(config.smtp);
  const worker = new OutboxWorker(createDb(pool), transport, {
    render: renderOutboxMail,
    sms: config.sms ? createSmsSender(config.sms) : undefined,
    push: config.push ? createPushDelivery(pool, createPushClient(config.push)) : undefined,
  });
  const signals = new SignalsWorker(pool);
  worker.start();
  signals.start();
  const pruner = new RateLimitPruner(pool);
  pruner.start();
  const payments = config.apiInternalUrl
    ? new PaymentsReconciler(pool, config.apiInternalUrl)
    : undefined;
  payments?.start();
  if (!payments) logger.log({ msg: 'API_INTERNAL_URL is unset: payments are not reconciled' });
  logger.log({
    msg: 'worker started',
    nodeEnv: config.nodeEnv,
    smtpHost: config.smtp.host,
    smtpPort: config.smtp.port,
    smtpRequireTls: config.smtp.requireTls,
    sms: config.sms?.driver ?? 'off',
    push: config.push?.driver ?? 'off',
  });

  let stopping = false;
  const stop = (signal: NodeJS.Signals): void => {
    if (stopping) return;
    stopping = true;
    logger.log({ msg: 'worker stopping', signal });
    const timeout = setTimeout(() => {
      logger.error({ msg: 'worker did not stop in time; unfinished claims will expire' });
      process.exit(1);
    }, STOP_TIMEOUT_MS);
    timeout.unref();
    Promise.all([worker.stop(), signals.stop(), pruner.stop(), payments?.stop()])
      .then(async () => {
        transport.close();
        await pool.end();
        logger.log({ msg: 'worker stopped' });
        await flushMonitoring();
        process.exit(0);
      })
      .catch((err: unknown) => {
        logger.error({ msg: 'worker stop failed', error: describeFailure(err, []) });
        void flushMonitoring().finally(() => process.exit(1));
      });
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

main();
