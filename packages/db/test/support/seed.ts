import pg from 'pg';
import { uuidv7 } from '../../src/uuidv7.js';

export interface Tenants {
  a: string;
  b: string;
}

/** Two organizations, written as the superuser (organization is a global table). */
export async function createTenants(superuserUrl: string, label: string): Promise<Tenants> {
  const a = uuidv7();
  const b = uuidv7();
  const client = new pg.Client({ connectionString: superuserUrl });
  await client.connect();
  try {
    await client.query(
      'INSERT INTO app.organization (id, name, slug) VALUES ($1, $2, $3), ($4, $5, $6)',
      [
        a,
        `Store A ${label}`,
        `store-a-${label}-${a}`,
        b,
        `Store B ${label}`,
        `store-b-${label}-${b}`,
      ],
    );
  } finally {
    await client.end();
  }
  return { a, b };
}

/** Runs one query as the superuser (bypasses RLS: for checking what really is in a table). */
export async function asSuperuser<R extends pg.QueryResultRow = pg.QueryResultRow>(
  superuserUrl: string,
  text: string,
  values: unknown[] = [],
): Promise<pg.QueryResult<R>> {
  const client = new pg.Client({ connectionString: superuserUrl });
  await client.connect();
  try {
    return await client.query<R>(text, values);
  } finally {
    await client.end();
  }
}

/** The error message of a failing promise, or null when it succeeds. */
export async function errorOf(fn: () => Promise<unknown>): Promise<string | null> {
  try {
    await fn();
    return null;
  } catch (err) {
    // Drizzle wraps driver errors; the Postgres message is on the cause.
    const e = err as { message?: string; cause?: { message?: string } };
    return [e.message, e.cause?.message].filter(Boolean).join(' | ');
  }
}
