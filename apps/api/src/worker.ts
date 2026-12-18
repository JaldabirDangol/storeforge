import { Logger } from '@nestjs/common';
import { ConfigError, loadConfig } from './platform/config/index.js';

/**
 * Background worker entry (same image as the api, `node dist/worker.js`).
 *
 * Placeholder: it validates configuration, logs that it started and waits for
 * SIGTERM. The transactional outbox and job processing (emails, low-stock
 * alerts, webhook retries, cleanup) land here later, polling PostgreSQL with
 * FOR UPDATE SKIP LOCKED.
 */
const logger = new Logger('Worker');
const IDLE_TICK_MS = 30_000;

function main(): void {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    console.error(err instanceof ConfigError ? err.message : err);
    process.exit(1);
  }

  logger.log(`Worker started (${config.nodeEnv}, ${config.deploymentMode} mode); no jobs yet`);

  // Keeps the process alive; the job loop replaces this.
  const timer = setInterval(() => {}, IDLE_TICK_MS);

  const stop = (signal: NodeJS.Signals): void => {
    logger.log(`${signal} received, worker stopping`);
    clearInterval(timer);
    process.exit(0);
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}

main();
