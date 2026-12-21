/**
 * Browser error reporting, off unless the server rendered its settings. Sends only what
 * `@storeforge/contracts/monitoring` allows: no cookies, referrer, query strings or user.
 */
import { createReporter, type Reporter } from '@storeforge/contracts/monitoring';
import { readReportingContent, type BrowserReportingConfig } from '../../server/monitoring';

let reporter: Reporter | null = null;

/** Noise no code of ours can fix. */
function ignored(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.message.startsWith('ResizeObserver loop') ||
    /(chrome|moz|safari-web)-extension:\/\//.test(error.stack ?? '')
  );
}

export function captureBrowserError(error: unknown): void {
  if (!reporter || ignored(error)) return;
  reporter.capture(error, { transaction: window.location.pathname });
}

export function initBrowserMonitoring(): void {
  if (typeof window === 'undefined' || reporter) return;
  let config: BrowserReportingConfig;
  try {
    const content = readReportingContent();
    if (!content) return;
    config = JSON.parse(content) as BrowserReportingConfig;
  } catch {
    return;
  }
  reporter = createReporter({
    ...config,
    runtime: 'browser',
    maxPerMinute: 10,
    init: { credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: true },
  });
  // React reports errors it recovers from (a failed hydration) here too.
  window.addEventListener('error', (event) => {
    if (event.error) captureBrowserError(event.error);
  });
  window.addEventListener('unhandledrejection', (event) => captureBrowserError(event.reason));
}
