import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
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
  /** Receives the plan's lines (what will be applied, warnings). */
  log?: (line: string) => void;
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

/** One migration of this version, from meta/_journal.json and its .sql file. */
export interface JournalMigration {
  tag: string;
  /** The journal's `when`; drizzle stores it as created_at once applied. */
  when: number;
  /** sha256 of the file, computed the way drizzle does. */
  hash: string;
}

/** One row of drizzle.__drizzle_migrations. */
export interface AppliedMigration {
  hash: string;
  createdAt: number;
}

/**
 * What a migration run would do, worked out before drizzle runs.
 *
 * drizzle's migrator applies only the journal entries whose `when` is newer than the newest
 * applied migration. A migration merged after a newer one has already run (two branches
 * merged in the "wrong" order) would be skipped without a word, and the api would then fail
 * against a schema that lacks it. This plan finds that case and refuses to go on.
 */
export interface MigrationPlan {
  /** Newest applied migration's tag (or its timestamp when this version does not know it). */
  last: string | null;
  /** Will be applied, in this order. */
  pending: JournalMigration[];
  /** Not applied, but older than the newest applied one: drizzle would skip them. An error. */
  skipped: JournalMigration[];
  /** Journal entries whose `when` is not newer than the entry before them. An error. */
  outOfOrder: JournalMigration[];
  /** Applied, but the file has changed since (migrations must not be edited once shipped). */
  changed: JournalMigration[];
  /** Applied rows this version does not know: a newer version ran here (rollback). */
  unknown: AppliedMigration[];
}

export class MigrationPlanError extends Error {
  constructor(
    message: string,
    readonly plan: MigrationPlan,
  ) {
    super(message);
    this.name = 'MigrationPlanError';
  }
}

/** Reads meta/_journal.json and every migration file it names. */
export async function readJournal(
  folder: string = defaultMigrationsFolder,
): Promise<JournalMigration[]> {
  const journal = JSON.parse(await readFile(join(folder, 'meta', '_journal.json'), 'utf8')) as {
    entries: { tag: string; when: number }[];
  };
  return Promise.all(
    journal.entries.map(async ({ tag, when }) => {
      const text = await readFile(join(folder, `${tag}.sql`), 'utf8');
      return { tag, when, hash: createHash('sha256').update(text).digest('hex') };
    }),
  );
}

/** Compares this version's journal with what the database has applied. Pure. */
export function planMigrations(
  journal: JournalMigration[],
  applied: AppliedMigration[],
): MigrationPlan {
  const outOfOrder = journal.filter((m, i) => i > 0 && m.when <= journal[i - 1]!.when);
  const appliedByTime = new Map(applied.map((a) => [a.createdAt, a]));
  const known = new Set(journal.map((m) => m.when));
  const newest = applied.reduce<AppliedMigration | null>(
    (acc, a) => (acc === null || a.createdAt > acc.createdAt ? a : acc),
    null,
  );
  const lastTime = newest?.createdAt ?? -Infinity;
  const pending: JournalMigration[] = [];
  const skipped: JournalMigration[] = [];
  const changed: JournalMigration[] = [];
  for (const m of journal) {
    const row = appliedByTime.get(m.when);
    if (row) {
      if (row.hash !== m.hash) changed.push(m);
    } else if (m.when > lastTime) {
      pending.push(m);
    } else {
      skipped.push(m);
    }
  }
  const lastTag = newest ? journal.find((m) => m.when === newest.createdAt)?.tag : undefined;
  return {
    last: newest ? (lastTag ?? `unknown migration from ${newest.createdAt}`) : null,
    pending,
    skipped,
    outOfOrder,
    changed,
    unknown: applied.filter((a) => !known.has(a.createdAt)),
  };
}

/** Human-readable lines for a plan; `errors` is empty when the run may go on. */
export function describePlan(plan: MigrationPlan): { lines: string[]; errors: string[] } {
  const lines: string[] = [];
  const errors: string[] = [];
  for (const m of plan.outOfOrder) {
    errors.push(
      `migration ${m.tag} is not newer than the one before it in meta/_journal.json; give it a later "when"`,
    );
  }
  for (const m of plan.skipped) {
    errors.push(
      `migration ${m.tag} has not run here but is older than the newest applied one (${plan.last}); ` +
        'drizzle would skip it. Give it a "when" newer than every shipped migration.',
    );
  }
  if (plan.unknown.length > 0) {
    lines.push(
      `warning: this database has ${plan.unknown.length} migration(s) that this version does not know; ` +
        'a newer version ran here. Going on: releases only add to the schema (docs/deployment/upgrades.md).',
    );
  }
  for (const m of plan.changed) {
    lines.push(`warning: migration ${m.tag} has changed since it was applied here`);
  }
  if (plan.pending.length === 0) {
    lines.push(`database is up to date (last migration: ${plan.last ?? 'none'})`);
  } else {
    lines.push(
      `${plan.pending.length} migration(s) to apply: ${plan.pending.map((m) => m.tag).join(', ')}`,
    );
  }
  return { lines, errors };
}

async function readApplied(client: pg.Client): Promise<AppliedMigration[]> {
  const exists = await client.query<{ t: string | null }>(
    "SELECT to_regclass('drizzle.__drizzle_migrations')::text AS t",
  );
  if (!exists.rows[0]?.t) return [];
  const r = await client.query<{ hash: string; created_at: string }>(
    'SELECT hash, created_at FROM drizzle.__drizzle_migrations',
  );
  return r.rows.map((row) => ({ hash: row.hash, createdAt: Number(row.created_at) }));
}

/** Reads the plan without changing anything (`node dist/migrate.js --status`). */
export async function migrationStatus(
  migrationUrl: string,
  folder: string = defaultMigrationsFolder,
): Promise<MigrationPlan> {
  const client = new pg.Client({ connectionString: migrationUrl });
  await client.connect();
  try {
    await client.query('SET ROLE app_owner');
    return planMigrations(await readJournal(folder), await readApplied(client));
  } finally {
    await client.end();
  }
}

/**
 * Applies the drizzle-kit migrations in order. Connects as app_migrate, takes an advisory lock,
 * switches to app_owner so every object is owned by app_owner, and records applied migrations
 * in drizzle.__drizzle_migrations. All pending migrations run in one transaction.
 *
 * Before drizzle runs, the plan is checked (see MigrationPlan): a migration drizzle would skip
 * stops the run with MigrationPlanError and nothing is applied. `log` receives the plan's lines.
 */
export async function applyMigrations(
  migrationUrl: string,
  folder: string = defaultMigrationsFolder,
  log: (line: string) => void = () => undefined,
): Promise<MigrationPlan> {
  const client = new pg.Client({ connectionString: migrationUrl });
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    await client.query('SET ROLE app_owner');
    const plan = planMigrations(await readJournal(folder), await readApplied(client));
    const { lines, errors } = describePlan(plan);
    if (errors.length > 0) {
      throw new MigrationPlanError(`migrations not applied:\n  ${errors.join('\n  ')}`, plan);
    }
    lines.forEach((line) => log(line));
    await migrate(drizzle({ client }), {
      migrationsFolder: folder,
      migrationsSchema: 'drizzle',
      migrationsTable: '__drizzle_migrations',
    });
    await client.query('RESET ROLE');
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
    return plan;
  } finally {
    await client.end();
  }
}

/** Roles (when a superuser URL is given), then migrations. */
export async function runMigrations(options: MigrateOptions): Promise<MigrationPlan> {
  if (options.superuserUrl) {
    if (!options.passwords) {
      throw new Error('passwords are required to apply the roles file');
    }
    await applyRoles(options.superuserUrl, options.passwords);
  }
  return applyMigrations(options.migrationUrl, options.migrationsFolder, options.log);
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set`);
  }
  return value;
}

/**
 * CLI: `node dist/migrate.js [--status]`
 *   --status                 print what would be applied and change nothing; exit 1 when a
 *                            migration would be skipped (see MigrationPlan)
 *   MIGRATION_DATABASE_URL   app_migrate's URL (required)
 *   BOOTSTRAP_DATABASE_URL   superuser URL for the same database (optional: also apply roles),
 *                            then APP_MIGRATE_PASSWORD, APP_USER_PASSWORD, APP_WORKER_PASSWORD
 *                            and APP_BACKUP_PASSWORD are required.
 */
async function main(): Promise<void> {
  if (process.argv.includes('--status')) {
    const { lines, errors } = describePlan(
      await migrationStatus(requiredEnv('MIGRATION_DATABASE_URL')),
    );
    lines.forEach((line) => console.log(line));
    errors.forEach((line) => console.error(`error: ${line}`));
    if (errors.length > 0) process.exitCode = 1;
    return;
  }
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
    log: (line) => console.log(line),
  });
  console.log('migrations applied');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
