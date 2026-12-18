import { EnvSchema, type AppConfig } from './config.schema.js';

/** Thrown when the environment is missing or has invalid settings. */
export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

/**
 * Parses the environment once at startup and fails fast with a message that
 * names every bad variable. Values are never echoed, since some are secrets.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const result = EnvSchema.safeParse(env);
  if (!result.success) {
    const lines = result.error.issues.map((issue) => {
      const name = issue.path.join('.') || '(environment)';
      const reason =
        issue.code === 'invalid_type' && env[name] === undefined ? 'is required' : issue.message;
      return `  - ${name}: ${reason}`;
    });
    throw new ConfigError(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  const e = result.data;
  return {
    nodeEnv: e.NODE_ENV,
    port: e.PORT,
    deploymentMode: e.DEPLOYMENT_MODE,
    databaseUrl: e.DATABASE_URL,
    adminHost: e.ADMIN_HOST,
    storeHost: e.STORE_HOST,
    apiHost: e.API_HOST,
    adminOrigin: `https://${e.ADMIN_HOST}`,
    authSecret: e.BETTER_AUTH_SECRET,
  };
}
