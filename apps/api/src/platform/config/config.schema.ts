import { parseDsn } from '@storeforge/contracts/monitoring';
import { z } from 'zod';

/** Host name with an optional port, no scheme or path: `admin.example.com`, `app.localhost:8443`. */
const host = z
  .string()
  .trim()
  .toLowerCase()
  .max(260)
  .regex(
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*(?::\d{1,5})?$/,
    'must be a host name such as admin.example.com, without https:// or a path',
  );

const emptyAsUnset = (v: unknown) => (v === '' ? undefined : v);

const optionalHost = z.preprocess((v) => (v === '' ? undefined : v), host.optional());

const postgresUrl = z
  .string()
  .trim()
  .refine((v) => {
    try {
      const url = new URL(v);
      return url.protocol === 'postgres:' || url.protocol === 'postgresql:';
    } catch {
      return false;
    }
  }, 'must be a postgres:// or postgresql:// URL');

const perMinute = z.preprocess(
  emptyAsUnset,
  z.coerce.number().int().min(10).max(1_000_000).default(600),
);

/** Optional error reporting to a Sentry-compatible service; off when SENTRY_DSN is unset. */
const monitoringEnv = {
  SENTRY_DSN: z.preprocess(
    emptyAsUnset,
    z
      .string()
      .trim()
      .refine((v) => parseDsn(v) !== null, 'must look like https://<key>@<host>/<project>')
      .optional(),
  ),
  SENTRY_ENVIRONMENT: z.preprocess(emptyAsUnset, z.string().trim().max(64).optional()),
  /** The version shown with each event; compose passes IMAGE_TAG. */
  SENTRY_RELEASE: z.preprocess(emptyAsUnset, z.string().trim().max(128).optional()),
};

const optionalSecret = z.preprocess(emptyAsUnset, z.string().trim().min(8).max(256).optional());
const paymentMode = z.preprocess(emptyAsUnset, z.enum(['test', 'live']).optional());

/**
 * Online payments. A provider is off until all of its settings are given. `test` talks to the
 * provider's sandbox; there is no default, so a shop never takes sandbox money by oversight.
 */
const paymentEnv = {
  KHALTI_SECRET_KEY: optionalSecret,
  KHALTI_MODE: paymentMode,
  ESEWA_PRODUCT_CODE: z.preprocess(emptyAsUnset, z.string().trim().min(1).max(64).optional()),
  ESEWA_SECRET_KEY: optionalSecret,
  ESEWA_MODE: paymentMode,
  /** How long an unpaid online order keeps its stock. */
  PAYMENT_HOLD_MINUTES: z.preprocess(
    emptyAsUnset,
    z.coerce.number().int().min(15).max(1440).default(60),
  ),
};
/**
 * Optional text messages; off when SMS_DRIVER is unset. `sparrow` is Sparrow SMS (Nepal), `log`
 * writes messages to the worker's log (development only). The api and the worker both read it.
 */
const smsDriver = z.preprocess(emptyAsUnset, z.enum(['sparrow', 'log']).optional());

const smsLimit = (fallback: number) =>
  z.preprocess(emptyAsUnset, z.coerce.number().int().min(1).max(1_000_000).default(fallback));

function refuseLogDriverInProduction(
  env: { NODE_ENV: string; SMS_DRIVER?: string | undefined },
  ctx: z.core.$RefinementCtx,
): void {
  if (env.SMS_DRIVER === 'log' && env.NODE_ENV === 'production') {
    ctx.addIssue({
      code: 'custom',
      path: ['SMS_DRIVER'],
      message: 'log is for development only: it writes sign-in codes to the log',
    });
  }
}

/**
 * Optional push notifications to the shopper app; off when PUSH_DRIVER is unset. `expo` sends
 * them through Expo's push service. The api reads it to queue them, the worker to send them.
 */
const pushDriver = z.preprocess(emptyAsUnset, z.enum(['expo']).optional());

/** Environment variables read by the api and the worker (architecture section 11). */
export const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DEPLOYMENT_MODE: z.enum(['single', 'multi']).default('single'),
    /** Runtime connection, as `app_user` (no BYPASSRLS). */
    DATABASE_URL: postgresUrl,
    /** Dashboard host, for example `admin.example.com` or `app.<platform>.com`. */
    ADMIN_HOST: host,
    /** Shop host, for example `shop.example.com`. */
    STORE_HOST: host,
    /** Host for mobile apps and integrations; empty until a mobile app ships. */
    API_HOST: optionalHost,
    /**
     * Signs staff session cookies and tokens (Better Auth). 32+ random bytes, for example
     * `openssl rand -base64 32`. Changing it signs every staff member out.
     */
    BETTER_AUTH_SECRET: z
      .string()
      .min(32, 'must be at least 32 characters (openssl rand -base64 32)'),
    ...monitoringEnv,
    ...paymentEnv,
    SMS_DRIVER: smsDriver,
    /** The most texts one store may queue in an hour and in a day: the cost ceiling. */
    SMS_HOURLY_LIMIT: smsLimit(100),
    SMS_DAILY_LIMIT: smsLimit(500),
    PUSH_DRIVER: pushDriver,
    /** Requests a minute one client address may make to `/store`. */
    RATE_LIMIT_STORE_PER_MINUTE: perMinute,
    /** Requests a minute one staff member may make to `/admin`. */
    RATE_LIMIT_ADMIN_PER_MINUTE: perMinute,
    /** Where uploaded files go: this server's disk, or an S3-compatible bucket. */
    STORAGE_DRIVER: z.preprocess(emptyAsUnset, z.enum(['disk', 's3']).default('disk')),
    /** Directory of the `disk` driver (the `media` volume in production). */
    MEDIA_DIR: z.preprocess(emptyAsUnset, z.string().trim().min(1).max(1024).default('.media')),
    /** The `s3` driver. The endpoint is empty for AWS itself. */
    S3_ENDPOINT: z.preprocess(emptyAsUnset, z.url({ protocol: /^https?$/ }).optional()),
    S3_REGION: z.preprocess(emptyAsUnset, z.string().trim().max(64).default('auto')),
    S3_BUCKET: z.preprocess(emptyAsUnset, z.string().trim().min(3).max(63).optional()),
    S3_ACCESS_KEY: z.preprocess(emptyAsUnset, z.string().max(256).optional()),
    S3_SECRET_KEY: z.preprocess(emptyAsUnset, z.string().max(256).optional()),
    /** `true` for services that take the bucket in the path, such as RustFS and MinIO. */
    S3_FORCE_PATH_STYLE: z.preprocess(emptyAsUnset, z.enum(['true', 'false']).default('false')),
    /**
     * Development only: the HTTPS port the dev proxy listens on when 443 is taken, for example
     * 8443. Dashboard and store links and the trusted origin then carry it
     * (`https://app.localhost:8443`). Unset means the default port. Refused in production.
     */
    PUBLIC_HTTPS_PORT: z.preprocess(
      emptyAsUnset,
      z.coerce.number().int().min(1).max(65535).optional(),
    ),
  })
  .superRefine((env, ctx) => {
    if (env.STORAGE_DRIVER !== 's3') return;
    for (const name of ['S3_BUCKET', 'S3_ACCESS_KEY', 'S3_SECRET_KEY'] as const) {
      if (env[name] === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: [name],
          message: 'is required with STORAGE_DRIVER=s3',
        });
      }
    }
    // `auto` is what services such as Cloudflare R2 take; AWS needs the bucket's region.
    if (env.S3_ENDPOINT === undefined && env.S3_REGION === 'auto') {
      ctx.addIssue({
        code: 'custom',
        path: ['S3_REGION'],
        message: "is required for AWS S3 (the bucket's region), or set S3_ENDPOINT",
      });
    }
  })
  .superRefine(refuseLogDriverInProduction)
  .superRefine((env, ctx) => {
    const together = (names: readonly (keyof typeof env)[]) => {
      if (names.every((name) => env[name] === undefined)) return;
      for (const name of names.filter((n) => env[n] === undefined)) {
        ctx.addIssue({
          code: 'custom',
          path: [name],
          message: `is required when ${names.filter((n) => n !== name).join(' or ')} is set`,
        });
      }
    };
    together(['KHALTI_SECRET_KEY', 'KHALTI_MODE']);
    together(['ESEWA_PRODUCT_CODE', 'ESEWA_SECRET_KEY', 'ESEWA_MODE']);
  })
  .superRefine((env, ctx) => {
    if (env.PUBLIC_HTTPS_PORT === undefined) return;
    const issue = (message: string) =>
      ctx.addIssue({ code: 'custom', path: ['PUBLIC_HTTPS_PORT'], message });
    if (env.NODE_ENV === 'production') {
      issue('is for local development only and is refused when NODE_ENV=production');
    } else if (env.PUBLIC_HTTPS_PORT === 443) {
      issue('443 is the default HTTPS port: leave it unset');
    }
    if (env.ADMIN_HOST?.includes(':') || env.STORE_HOST?.includes(':')) {
      issue(
        'cannot be combined with a port in ADMIN_HOST or STORE_HOST: set the port in one place',
      );
    }
  });

export type Env = z.infer<typeof EnvSchema>;

/** Parsed configuration, with values derived from the environment. */
export interface AppConfig {
  nodeEnv: Env['NODE_ENV'];
  port: number;
  deploymentMode: Env['DEPLOYMENT_MODE'];
  databaseUrl: string;
  adminHost: string;
  storeHost: string;
  apiHost: string | undefined;
  /** PUBLIC_HTTPS_PORT: the dev proxy's HTTPS port; undefined (always, in production) means 443. */
  publicHttpsPort: number | undefined;
  /**
   * Exact `Origin` the dashboard sends. Always https: local development runs
   * behind Caddy with `.localhost` certificates (Issue 3), on PUBLIC_HTTPS_PORT when set.
   */
  adminOrigin: string;
  /** BETTER_AUTH_SECRET. Never logged or sent to clients. */
  authSecret: string;
  /** Where uploaded files are kept (STORAGE_DRIVER, MEDIA_DIR or S3_*). */
  storage: StorageConfig;
  /** RATE_LIMIT_*_PER_MINUTE: the general api limits. */
  rateLimits: { storePerMinute: number; adminPerMinute: number };
  /** SENTRY_*; absent when error reporting is off. */
  monitoring?: MonitoringConfig;
  /** KHALTI_*, ESEWA_* and PAYMENT_HOLD_MINUTES; absent means every provider is off. */
  payments?: PaymentsConfig;
  /** SMS_*; absent when text messages are off. The api queues them, the worker holds the keys. */
  sms?: { driver: 'sparrow' | 'log'; hourlyLimit: number; dailyLimit: number };
  /** PUSH_DRIVER; absent when push notifications are off. The api queues them. */
  push?: { driver: 'expo' };
}

export interface PaymentsConfig {
  holdMinutes: number;
  /** Secrets are never logged or sent to clients. */
  khalti?: { secretKey: string; mode: 'test' | 'live' };
  esewa?: { productCode: string; secretKey: string; mode: 'test' | 'live' };
}

/** How the worker sends a push notification. EXPO_ACCESS_TOKEN is never logged. */
export interface PushSenderConfig {
  driver: 'expo';
  /** Set when the Expo project requires access tokens for push (enhanced push security). */
  accessToken: string | undefined;
}

/** How the worker sends a text. SPARROW_SMS_TOKEN is never logged. */
export type SmsSenderConfig =
  { driver: 'log' } | { driver: 'sparrow'; token: string; from: string; url: string };

export interface MonitoringConfig {
  dsn: string;
  environment: string;
  release: string | undefined;
}

/** Settings of the file storage platform service. */
export interface StorageConfig {
  driver: 'disk' | 's3';
  /** Absolute directory of the disk driver. */
  mediaDir: string;
  /** Set with the `s3` driver only. */
  s3?: S3Settings;
}

/** S3_*. The keys are never logged or sent to clients. */
export interface S3Settings {
  bucket: string;
  region: string;
  /** Undefined means AWS. */
  endpoint: string | undefined;
  accessKey: string;
  secretKey: string;
  forcePathStyle: boolean;
}

/** An SMTP server name or IP address, no port (that is SMTP_PORT). */
const smtpHost = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .regex(
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/,
    'must be a host name such as smtp.example.com, without a port',
  );

/** `no-reply@example.com` or `Example Shop <no-reply@example.com>`, on one line. */
const mailbox = z
  .string()
  .trim()
  .max(320)
  .regex(
    /^(?:[^<>\r\n]*<[^<>\s@]+@[^<>\s@]+>|[^<>\s@]+@[^<>\s@]+)$/,
    'must be an address such as no-reply@example.com or "Shop <no-reply@example.com>"',
  );

/**
 * Environment variables read by the worker (`node dist/worker.js`). Its own schema: the worker
 * holds no auth secret and no host settings, only its database login (app_worker) and SMTP.
 * Outside development SMTP_HOST and SMTP_FROM are required; in development they default to
 * Mailpit on 127.0.0.1:1025 (compose.dev.yml).
 */
export const WorkerEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    /** Worker connection, as `app_worker` (no BYPASSRLS). */
    DATABASE_URL: postgresUrl,
    ...monitoringEnv,
    /**
     * Where the api answers on the internal network. The worker asks it to reconcile online
     * payments; defaults to `http://127.0.0.1:3000` in development, otherwise off when unset.
     */
    API_INTERNAL_URL: z.preprocess(emptyAsUnset, z.url({ protocol: /^https?$/ }).optional()),
    SMTP_HOST: z.preprocess(emptyAsUnset, smtpHost.optional()),
    SMTP_PORT: z.preprocess(emptyAsUnset, z.coerce.number().int().min(1).max(65535).optional()),
    SMTP_USER: z.preprocess(emptyAsUnset, z.string().max(320).optional()),
    SMTP_PASSWORD: z.preprocess(emptyAsUnset, z.string().max(1024).optional()),
    SMTP_FROM: z.preprocess(emptyAsUnset, mailbox.optional()),
    /**
     * Require STARTTLS on ports other than 465. Defaults to on in production and off elsewhere;
     * set `false` only for a relay on the same host or private network that cannot do TLS.
     */
    SMTP_REQUIRE_TLS: z.preprocess(emptyAsUnset, z.enum(['true', 'false']).optional()),
    SMS_DRIVER: smsDriver,
    /** From the Sparrow SMS dashboard, with SMS_DRIVER=sparrow. */
    SPARROW_SMS_TOKEN: z.preprocess(emptyAsUnset, z.string().trim().max(512).optional()),
    /** The sender identity Sparrow SMS gave the account. */
    SPARROW_SMS_FROM: z.preprocess(emptyAsUnset, z.string().trim().max(32).optional()),
    /** Only to point at another endpoint, for example in a test. */
    SPARROW_SMS_URL: z.preprocess(emptyAsUnset, z.url({ protocol: /^https?$/ }).optional()),
    PUSH_DRIVER: pushDriver,
    /** Optional, with PUSH_DRIVER=expo: an access token from the Expo project's settings. */
    EXPO_ACCESS_TOKEN: z.preprocess(emptyAsUnset, z.string().trim().min(8).max(512).optional()),
  })
  .superRefine(refuseLogDriverInProduction)
  .superRefine((env, ctx) => {
    if (env.SMS_DRIVER !== 'sparrow') return;
    for (const name of ['SPARROW_SMS_TOKEN', 'SPARROW_SMS_FROM'] as const) {
      if (env[name] === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: [name],
          message: 'is required with SMS_DRIVER=sparrow',
        });
      }
    }
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'development') {
      for (const name of ['SMTP_HOST', 'SMTP_FROM'] as const) {
        if (env[name] === undefined) {
          ctx.addIssue({ code: 'custom', path: [name], message: 'is required' });
        }
      }
    }
    if ((env.SMTP_USER === undefined) !== (env.SMTP_PASSWORD === undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: [env.SMTP_USER === undefined ? 'SMTP_USER' : 'SMTP_PASSWORD'],
        message: 'SMTP_USER and SMTP_PASSWORD must be set together',
      });
    }
  });

export type WorkerEnv = z.infer<typeof WorkerEnvSchema>;

/** Outgoing mail server. */
export interface SmtpConfig {
  host: string;
  port: number;
  /** SMTP_USER and SMTP_PASSWORD; undefined for a server without authentication (Mailpit). */
  auth: { user: string; pass: string } | undefined;
  /** Sender of every mail, SMTP_FROM. */
  from: string;
  /**
   * Refuse to send unless the connection is encrypted: implicit TLS on port 465, otherwise
   * STARTTLS is required. On in production, so a password never crosses the network in clear.
   */
  requireTls: boolean;
}

/** Parsed worker configuration. */
export interface WorkerConfig {
  nodeEnv: WorkerEnv['NODE_ENV'];
  databaseUrl: string;
  smtp: SmtpConfig;
  monitoring?: MonitoringConfig;
  /** Unset: the worker does not reconcile payments. */
  apiInternalUrl?: string;
  /** Absent when text messages are off. */
  sms?: SmsSenderConfig;
  /** Absent when push notifications are off. */
  push?: PushSenderConfig;
}
