import { randomBytes } from 'node:crypto';
import pg from 'pg';
import type { TestProject } from 'vitest/node';
import { applyMigrations, applyRoles } from '../../src/migrate.js';
import { adminUrl, testPasswords, urlsFor } from './env.js';

const DB_PREFIX = 'sf_db_test';

// Roles are cluster-wide, so another test run may be granting to the same roles right now.
// Postgres reports that as "tuple concurrently updated"; the roles file is idempotent, so retry.
async function withRetry<T>(fn: () => Promise<T>, attempts = 5): Promise<T> {
  for (let i = 1; ; i += 1) {
    try {
      return await fn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const retryable = /concurrently|deadlock|could not serialize/i.test(msg);
      if (!retryable || i >= attempts) throw err;
      await new Promise((r) => setTimeout(r, 200 * i));
    }
  }
}

async function admin<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

export default async function setup(project: TestProject) {
  const database = `${DB_PREFIX}_${Date.now()}_${randomBytes(3).toString('hex')}`;
  await admin((c) => c.query(`CREATE DATABASE "${database}"`));
  const urls = urlsFor(database);
  try {
    await withRetry(() => applyRoles(urls.superuser, testPasswords));
    await applyMigrations(urls.migrate);
  } catch (err) {
    await admin((c) => c.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`));
    throw err;
  }
  project.provide('testDb', urls);

  return async () => {
    await admin((c) => c.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`));
  };
}
