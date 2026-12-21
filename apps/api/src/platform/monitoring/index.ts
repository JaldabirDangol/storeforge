import {
  createReporter,
  type CaptureContext,
  type Reporter,
} from '@storeforge/contracts/monitoring';
import type { MonitoringConfig } from '../config/index.js';

/**
 * Optional error reporting (SENTRY_DSN). One reporter per process; until
 * {@link initMonitoring} runs with a DSN, every call here does nothing. What an event may hold
 * is decided in `@storeforge/contracts/monitoring`.
 */
let reporter: Reporter = createReporter({ dsn: undefined, runtime: 'api' });

export function initMonitoring(
  config: MonitoringConfig | undefined,
  runtime: 'api' | 'worker',
): void {
  reporter = createReporter({
    dsn: config?.dsn,
    runtime,
    ...(config?.environment ? { environment: config.environment } : {}),
    ...(config?.release ? { release: config.release } : {}),
  });
}

export function captureError(error: unknown, context?: CaptureContext): void {
  reporter.capture(error, context);
}

export function flushMonitoring(timeoutMs = 2_000): Promise<void> {
  return reporter.flush(timeoutMs);
}

/**
 * Reports what was logged at `error` or `fatal` outside a request (the worker's loops, background
 * failures). Request failures are reported by the problem filter with the exception itself.
 */
export function captureLogEntry(entry: {
  context: string | undefined;
  message: unknown;
  detail: unknown;
  stack: string | undefined;
}): void {
  if (!reporter.enabled || entry.context === 'HTTP') return;
  if (entry.message instanceof Error) {
    reporter.capture(entry.message);
    return;
  }
  if (entry.detail instanceof Error) {
    reporter.capture(entry.detail, { tags: { log: String(entry.message).slice(0, 100) } });
    return;
  }
  const text = [entry.message, entry.detail].filter((v) => typeof v === 'string').join(': ');
  const error = new Error(text);
  error.name = entry.context ?? 'LogError';
  // The logger's own stack would say nothing about the failure.
  error.stack = entry.stack ?? '';
  reporter.capture(error);
}

/** Reports a crash (an uncaught exception or unhandled rejection), then exits as Node would. */
export function installCrashReporting(log: (error: unknown) => void): void {
  process.on('uncaughtException', (error) => {
    log(error);
    captureError(error, { level: 'fatal' });
    void flushMonitoring().finally(() => process.exit(1));
  });
}
