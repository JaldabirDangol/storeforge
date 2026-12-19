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
    /** Where uploaded files go. Only `disk` exists; an S3-compatible driver is a later option. */
    STORAGE_DRIVER: z.enum(['disk']).default('disk'),
    /** Directory of the `disk` driver (the `media` volume in production). */
    MEDIA_DIR: z.preprocess(emptyAsUnset, z.string().trim().min(1).max(1024).default('.media')),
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
  /** Where uploaded files are kept (STORAGE_DRIVER, MEDIA_DIR). */
  storage: StorageConfig;
}

/** Settings of the file storage platform service. */
export interface StorageConfig {
  driver: 'disk';
  /** Absolute directory of the disk driver. */
  mediaDir: string;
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
}
