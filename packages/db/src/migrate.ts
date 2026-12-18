import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { migrationsFolder as defaultMigrationsFolder, rolesSqlPath } from './paths.js';
import { fillPsqlVariables } from './psql-vars.js';

export { auditSqlPath, migrationsFolder, rolesSqlPath } from './paths.js';

/** Passwords for the four login roles created by sql/000_roles.sql. */
export interface RolePasswords {
  appMigrate: string;
  appUser: string;
  appWorker: string;
  appBackup: string;
}

export interface MigrateOptions {
  /** app_migrate's connection string. Migrations run on it as app_owner (SET ROLE). */
  migrationUrl: string;
  /**
   * Optional superuser connection string for the same database. When given, sql/000_roles.sql
   * runs first (creates or updates the roles and the database grants).
   */
  superuserUrl?: string;
  /** Required with superuserUrl. */
  passwords?: RolePasswords;
  migrationsFolder?: string;
}

// Any fixed number; only one migrator per database may run at a time.
const MIGRATION_LOCK_KEY = 7_302_118_442;

/** Runs sql/000_roles.sql as a superuser. Idempotent. */
export async function applyRoles(superuserUrl: string, passwords: RolePasswords): Promise<void> {
  const text = await readFile(rolesSqlPath, 'utf8');
  const filled = fillPsqlVariables(text, {
    app_migrate_password: passwords.appMigrate,
    app_user_password: passwords.appUser,
    app_worker_password: passwords.appWorker,
    app_backup_password: passwords.appBackup,
  });
  const client = new pg.Client({ connectionString: superuserUrl });
  await client.connect();
  try {
    await client.query(filled);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    await client.end();
  }
}

/**
 * Applies the drizzle-kit migrations in order. Connects as app_migrate, takes an advisory lock,
 * switches to app_owner so every object is owned by app_owner, and records applied migrations
 * in drizzle.__drizzle_migrations. All pending migrations run in one transaction.
 */
export async function applyMigrations(
  migrationUrl: string,
  folder: string = defaultMigrationsFolder,
): Promise<void> {
  const client = new pg.Client({ connectionString: migrationUrl });
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    await client.query('SET ROLE app_owner');
    await migrate(drizzle({ client }), {
      migrationsFolder: folder,
      migrationsSchema: 'drizzle',
      migrationsTable: '__drizzle_migrations',
    });
    await client.query('RESET ROLE');
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
  } finally {
    await client.end();
  }
}

/** Roles (when a superuser URL is given), then migrations. */
export async function runMigrations(options: MigrateOptions): Promise<void> {
  if (options.superuserUrl) {
    if (!options.passwords) {
      throw new Error('passwords are required to apply the roles file');
    }
    await applyRoles(options.superuserUrl, options.passwords);
  }
  await applyMigrations(options.migrationUrl, options.migrationsFolder);
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set`);
  }
  return value;
}

/**
 * CLI: `node dist/migrate.js`
 *   MIGRATION_DATABASE_URL   app_migrate's URL (required)
 *   BOOTSTRAP_DATABASE_URL   superuser URL for the same database (optional: also apply roles),
 *                            then APP_MIGRATE_PASSWORD, APP_USER_PASSWORD, APP_WORKER_PASSWORD
 *                            and APP_BACKUP_PASSWORD are required.
 */
async function main(): Promise<void> {
  const superuserUrl = process.env.BOOTSTRAP_DATABASE_URL;
  await runMigrations({
    migrationUrl: requiredEnv('MIGRATION_DATABASE_URL'),
    ...(superuserUrl
      ? {
          superuserUrl,
          passwords: {
            appMigrate: requiredEnv('APP_MIGRATE_PASSWORD'),
            appUser: requiredEnv('APP_USER_PASSWORD'),
            appWorker: requiredEnv('APP_WORKER_PASSWORD'),
            appBackup: requiredEnv('APP_BACKUP_PASSWORD'),
          },
        }
      : {}),
  });
  console.log('migrations applied');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
