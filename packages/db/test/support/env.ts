import type { RolePasswords } from '../../src/migrate.js';

/** Superuser URL used to create and drop the per-run test database. */
export const adminUrl =
  process.env.TEST_DATABASE_ADMIN_URL ?? 'postgres://postgres@127.0.0.1:5432/postgres';

/** Known test passwords for the login roles (roles are cluster-wide; these are for test clusters only). */
export const testPasswords: RolePasswords = {
  appMigrate: process.env.TEST_APP_MIGRATE_PASSWORD ?? 'test-app-migrate',
  appUser: process.env.TEST_APP_USER_PASSWORD ?? 'test-app-user',
  appWorker: process.env.TEST_APP_WORKER_PASSWORD ?? 'test-app-worker',
  appBackup: process.env.TEST_APP_BACKUP_PASSWORD ?? 'test-app-backup',
};

/** The admin URL pointed at another database and, optionally, another login. */
export function urlFor(database: string, user?: string, password?: string): string {
  const url = new URL(adminUrl);
  url.pathname = `/${database}`;
  if (user) {
    url.username = user;
    url.password = password ?? '';
  }
  return url.toString();
}

export interface TestDbUrls {
  database: string;
  superuser: string;
  migrate: string;
  user: string;
  worker: string;
  backup: string;
}

export function urlsFor(database: string): TestDbUrls {
  return {
    database,
    superuser: urlFor(database),
    migrate: urlFor(database, 'app_migrate', testPasswords.appMigrate),
    user: urlFor(database, 'app_user', testPasswords.appUser),
    worker: urlFor(database, 'app_worker', testPasswords.appWorker),
    backup: urlFor(database, 'app_backup', testPasswords.appBackup),
  };
}

declare module 'vitest' {
  export interface ProvidedContext {
    testDb: TestDbUrls;
  }
}
