import { resolve } from 'node:path';
import { z } from 'zod';
import { SPARROW_DEFAULT_URL } from '../sms/sparrow.js';
import {
  EnvSchema,
  WorkerEnvSchema,
  type AppConfig,
  type MonitoringConfig,
  type WorkerConfig,
} from './config.schema.js';

/** Thrown when the environment is missing or has invalid settings. */
export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

/**
 * Parses the environment once at startup and fails fast with a message that
 * names every bad variable. Values are never echoed, since some are secrets.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const e = parseEnv(EnvSchema, env);
  return {
    nodeEnv: e.NODE_ENV,
    port: e.PORT,
    deploymentMode: e.DEPLOYMENT_MODE,
    databaseUrl: e.DATABASE_URL,
    adminHost: e.ADMIN_HOST,
    storeHost: e.STORE_HOST,
    apiHost: e.API_HOST,
    publicHttpsPort: e.PUBLIC_HTTPS_PORT,
    adminOrigin: httpsOrigin(e.ADMIN_HOST, e.PUBLIC_HTTPS_PORT),
    authSecret: e.BETTER_AUTH_SECRET,
    ...monitoringOf(e),
    payments: {
      holdMinutes: e.PAYMENT_HOLD_MINUTES,
      // The schema requires each provider's settings together.
      ...(e.KHALTI_SECRET_KEY
        ? { khalti: { secretKey: e.KHALTI_SECRET_KEY, mode: e.KHALTI_MODE! } }
        : {}),
      ...(e.ESEWA_SECRET_KEY
        ? {
            esewa: {
              productCode: e.ESEWA_PRODUCT_CODE!,
              secretKey: e.ESEWA_SECRET_KEY,
              mode: e.ESEWA_MODE!,
            },
          }
        : {}),
    },
    ...(e.SMS_DRIVER
      ? {
          sms: {
            driver: e.SMS_DRIVER,
            hourlyLimit: e.SMS_HOURLY_LIMIT,
            dailyLimit: e.SMS_DAILY_LIMIT,
          },
        }
      : {}),
    ...(e.PUSH_DRIVER ? { push: { driver: e.PUSH_DRIVER } } : {}),
    rateLimits: {
      storePerMinute: e.RATE_LIMIT_STORE_PER_MINUTE,
      adminPerMinute: e.RATE_LIMIT_ADMIN_PER_MINUTE,
    },
    storage: {
      driver: e.STORAGE_DRIVER,
      mediaDir: resolve(e.MEDIA_DIR),
      ...(e.STORAGE_DRIVER === 's3'
        ? {
            s3: {
              // The schema requires these three with the s3 driver.
              bucket: e.S3_BUCKET!,
              accessKey: e.S3_ACCESS_KEY!,
              secretKey: e.S3_SECRET_KEY!,
              region: e.S3_REGION,
              endpoint: e.S3_ENDPOINT,
              forcePathStyle: e.S3_FORCE_PATH_STYLE === 'true',
            },
          }
        : {}),
    },
  };
}

function monitoringOf(e: {
  NODE_ENV: string;
  SENTRY_DSN?: string | undefined;
  SENTRY_ENVIRONMENT?: string | undefined;
  SENTRY_RELEASE?: string | undefined;
}): { monitoring?: MonitoringConfig } {
  if (!e.SENTRY_DSN) return {};
  return {
    monitoring: {
      dsn: e.SENTRY_DSN,
      environment: e.SENTRY_ENVIRONMENT ?? e.NODE_ENV,
      release: e.SENTRY_RELEASE,
    },
  };
}

/**
 * `https://host`, or `https://host:port` for a development HTTPS port. A host that already
 * names a port keeps it (the schema refuses setting both).
 */
export function httpsOrigin(host: string, port?: number): string {
  return port === undefined ? `https://${host}` : `https://${host}:${port}`;
}

/** Development default: Mailpit from infrastructure/compose/compose.dev.yml. */
const DEV_SMTP = {
  host: '127.0.0.1',
  port: 1025,
  from: 'Storeforge <no-reply@storeforge.localhost>',
};

/**
 * The worker's configuration (`node dist/worker.js`): its database login and the SMTP server.
 * Like {@link loadConfig}, it names every bad variable and never echoes a value.
 */
export function loadWorkerConfig(
  env: Record<string, string | undefined> = process.env,
): WorkerConfig {
  const e = parseEnv(WorkerEnvSchema, env);
  const host = e.SMTP_HOST ?? DEV_SMTP.host;
  const apiInternalUrl =
    e.API_INTERNAL_URL ?? (e.NODE_ENV === 'development' ? 'http://127.0.0.1:3000' : undefined);
  return {
    nodeEnv: e.NODE_ENV,
    databaseUrl: e.DATABASE_URL,
    ...monitoringOf(e),
    ...(apiInternalUrl ? { apiInternalUrl } : {}),
    ...(e.SMS_DRIVER === 'log' ? { sms: { driver: e.SMS_DRIVER } } : {}),
    ...(e.SMS_DRIVER === 'sparrow'
      ? {
          sms: {
            driver: e.SMS_DRIVER,
            // The schema requires both with the sparrow driver.
            token: e.SPARROW_SMS_TOKEN!,
            from: e.SPARROW_SMS_FROM!,
            url: e.SPARROW_SMS_URL ?? SPARROW_DEFAULT_URL,
          },
        }
      : {}),
    ...(e.PUSH_DRIVER ? { push: { driver: e.PUSH_DRIVER, accessToken: e.EXPO_ACCESS_TOKEN } } : {}),
    smtp: {
      host,
      port: e.SMTP_PORT ?? (e.SMTP_HOST === undefined ? DEV_SMTP.port : 587),
      auth:
        e.SMTP_USER !== undefined && e.SMTP_PASSWORD !== undefined
          ? { user: e.SMTP_USER, pass: e.SMTP_PASSWORD }
          : undefined,
      from: e.SMTP_FROM ?? DEV_SMTP.from,
      requireTls:
        e.SMTP_REQUIRE_TLS === undefined
          ? e.NODE_ENV === 'production'
          : e.SMTP_REQUIRE_TLS === 'true',
    },
  };
}

function parseEnv<S extends z.ZodType>(
  schema: S,
  env: Record<string, string | undefined>,
): z.output<S> {
  const result = schema.safeParse(env);
  if (!result.success) {
    const lines = result.error.issues.map((issue) => {
      const name = issue.path.join('.') || '(environment)';
      const reason =
        issue.code === 'invalid_type' && env[name] === undefined ? 'is required' : issue.message;
      return `  - ${name}: ${reason}`;
    });
    throw new ConfigError(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  return result.data;
}
