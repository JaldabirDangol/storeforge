import { randomBytes } from 'node:crypto';
import pg from 'pg';

const ADMIN_URL =
  process.env.TEST_DATABASE_ADMIN_URL ?? 'postgres://postgres@127.0.0.1:5432/postgres';

export interface TestDatabase {
  name: string;
  url: string;
  drop(): Promise<void>;
}

/** Creates a throwaway database named `sf_api_test_<random>`. */
export async function createTestDatabase(): Promise<TestDatabase> {
  const name = `sf_api_test_${randomBytes(6).toString('hex')}`;
  await withAdmin((client) => client.query(`create database "${name}"`));
  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  return {
    name,
    url: url.toString(),
    drop: () =>
      withAdmin((client) => client.query(`drop database if exists "${name}" with (force)`)),
  };
}

async function withAdmin(run: (client: pg.Client) => Promise<unknown>): Promise<void> {
  const client = new pg.Client({ connectionString: ADMIN_URL });
  await client.connect();
  try {
    await run(client);
  } finally {
    await client.end();
  }
}

export interface MigratedTestDatabase extends TestDatabase {
  /** The superuser on this database: seeds global rows and checks what is really stored. */
  superuserUrl: string;
  /** The runtime role the api uses (`app_user`, no BYPASSRLS). */
  appUserUrl: string;
  /** The worker's role (`app_worker`, no BYPASSRLS). */
  appWorkerUrl: string;
}

/**
 * A throwaway database with the roles file and every migration applied, the way an install
 * runs them. Roles are cluster-wide; their test passwords match packages/db's tests.
 */
export async function createMigratedTestDatabase(): Promise<MigratedTestDatabase> {
  const { applyMigrations, applyRoles } = await import('@storeforge/db/migrate');
  const db = await createTestDatabase();
  const passwords = {
    appMigrate: process.env.TEST_APP_MIGRATE_PASSWORD ?? 'test-app-migrate',
    appUser: process.env.TEST_APP_USER_PASSWORD ?? 'test-app-user',
    appWorker: process.env.TEST_APP_WORKER_PASSWORD ?? 'test-app-worker',
    appBackup: process.env.TEST_APP_BACKUP_PASSWORD ?? 'test-app-backup',
  };
  const as = (user: string, password: string) => {
    const url = new URL(db.url);
    url.username = user;
    url.password = password;
    return url.toString();
  };
  try {
    await withRetry(() => applyRoles(db.url, passwords));
    await applyMigrations(as('app_migrate', passwords.appMigrate));
  } catch (err) {
    await db.drop();
    throw err;
  }
  return {
    ...db,
    superuserUrl: db.url,
    appUserUrl: as('app_user', passwords.appUser),
    appWorkerUrl: as('app_worker', passwords.appWorker),
  };
}

/** Another run may be granting to the same cluster-wide roles; the roles file is idempotent. */
async function withRetry<T>(fn: () => Promise<T>, attempts = 5): Promise<T> {
  for (let i = 1; ; i += 1) {
    try {
      return await fn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/concurrently|deadlock|could not serialize/i.test(msg) || i >= attempts) throw err;
      await new Promise((r) => setTimeout(r, 200 * i));
    }
  }
}
