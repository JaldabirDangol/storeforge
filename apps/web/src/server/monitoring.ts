/**
 * What the browser needs to report errors, carried in a meta tag of the server render. Read on
 * the server from SENTRY_DSN, SENTRY_ENVIRONMENT and SENTRY_RELEASE, and in the browser back
 * from that tag. A DSN is public by design; unset (the default) renders nothing.
 */
import { parseDsn } from '@storeforge/contracts/monitoring';
import { createIsomorphicFn } from '@tanstack/react-start';

export const ERROR_REPORTING_META = 'sf-error-reporting';

export interface BrowserReportingConfig {
  dsn: string;
  environment?: string;
  release?: string;
}

export function configFromEnv(
  env: Record<string, string | undefined>,
): BrowserReportingConfig | null {
  const dsn = env.SENTRY_DSN?.trim();
  if (!dsn || !parseDsn(dsn)) return null;
  const environment = env.SENTRY_ENVIRONMENT || env.NODE_ENV;
  return {
    dsn,
    ...(environment ? { environment } : {}),
    ...(env.SENTRY_RELEASE ? { release: env.SENTRY_RELEASE } : {}),
  };
}

export const readReportingContent = createIsomorphicFn()
  .server((): string | null => {
    const config = configFromEnv(process.env);
    return config ? JSON.stringify(config) : null;
  })
  .client(
    (): string | null =>
      document.querySelector(`meta[name="${ERROR_REPORTING_META}"]`)?.getAttribute('content') ??
      null,
  );

export function errorReportingMeta(): { name: string; content: string }[] {
  const content = readReportingContent();
  return content ? [{ name: ERROR_REPORTING_META, content }] : [];
}
