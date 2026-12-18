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
export const EnvSchema = z.object({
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
  /**
   * Exact `Origin` the dashboard sends. Always https: local development runs
   * behind Caddy with `.localhost` certificates (Issue 3).
   */
  adminOrigin: string;
  /** BETTER_AUTH_SECRET. Never logged or sent to clients. */
  authSecret: string;
}
