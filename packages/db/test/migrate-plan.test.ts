import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyMigrations,
  applyRoles,
  describePlan,
  migrationStatus,
  migrationsFolder,
  MigrationPlanError,
  planMigrations,
  readJournal,
  type JournalMigration,
} from '../src/migrate.js';
import { adminUrl, testPasswords, urlsFor } from './support/env.js';

const m = (tag: string, when: number, hash = `h-${tag}`): JournalMigration => ({ tag, when, hash });
const applied = (...ms: JournalMigration[]) => ms.map((x) => ({ hash: x.hash, createdAt: x.when }));

describe('planMigrations', () => {
  const a = m('0001_a', 100);
  const b = m('0002_b', 200);
  const c = m('0003_c', 300);

  it('applies everything on an empty database', () => {
    const plan = planMigrations([a, b, c], []);
    expect(plan.pending.map((x) => x.tag)).toEqual(['0001_a', '0002_b', '0003_c']);
    expect(plan.last).toBeNull();
    expect(describePlan(plan)).toEqual({
      lines: ['3 migration(s) to apply: 0001_a, 0002_b, 0003_c'],
      errors: [],
    });
  });

  it('applies only the new ones after an upgrade', () => {
    const plan = planMigrations([a, b, c], applied(a, b));
    expect(plan.pending.map((x) => x.tag)).toEqual(['0003_c']);
    expect(plan.last).toBe('0002_b');
  });

  it('reports up to date when nothing is new', () => {
    expect(describePlan(planMigrations([a, b], applied(a, b))).lines).toEqual([
      'database is up to date (last migration: 0002_b)',
    ]);
  });

  it('refuses a migration that is older than the newest applied one (drizzle would skip it)', () => {
    // 0002_b was merged after 0003_c had already run here.
    const plan = planMigrations([a, b, c], applied(a, c));
    expect(plan.skipped.map((x) => x.tag)).toEqual(['0002_b']);
    expect(plan.pending).toEqual([]);
    const { errors } = describePlan(plan);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('0002_b');
    expect(errors[0]).toContain('0003_c');
  });

  it('refuses a journal whose timestamps go backwards', () => {
    const plan = planMigrations([a, c, b], []);
    expect(plan.outOfOrder.map((x) => x.tag)).toEqual(['0002_b']);
    expect(describePlan(plan).errors[0]).toContain('0002_b');
  });

  it('warns but goes on when the database is newer than this version (rollback)', () => {
    const plan = planMigrations([a, b], applied(a, b, c));
    expect(plan.unknown).toEqual([{ hash: c.hash, createdAt: 300 }]);
    expect(plan.pending).toEqual([]);
    expect(plan.skipped).toEqual([]);
    const { lines, errors } = describePlan(plan);
    expect(errors).toEqual([]);
    expect(lines[0]).toMatch(/1 migration\(s\) that this version does not know/);
    expect(lines.at(-1)).toBe(
      'database is up to date (last migration: unknown migration from 300)',
    );
  });

  it('warns when an applied migration file has changed', () => {
    const plan = planMigrations([a, { ...b, hash: 'edited' }], applied(a, b));
    expect(plan.changed.map((x) => x.tag)).toEqual(['0002_b']);
    expect(describePlan(plan).lines[0]).toBe(
      'warning: migration 0002_b has changed since it was applied here',
    );
  });
});

describe("the repository's journal", () => {
  it('has strictly increasing timestamps and unique tags, so no migration can be skipped', async () => {
    const journal = await readJournal();
    expect(planMigrations(journal, []).outOfOrder).toEqual([]);
    expect(new Set(journal.map((x) => x.tag)).size).toBe(journal.length);
  });
});

// A database of its own: these tests add migrations that the other test files must not see.
describe('applyMigrations on a real database', () => {
  const database = `sf_db_test_plan_${Date.now()}`;
  const urls = urlsFor(database);
  let folder: string;

  async function admin(sql: string) {
    const client = new pg.Client({ connectionString: adminUrl });
    await client.connect();
    try {
      await client.query(sql);
    } finally {
      await client.end();
    }
  }

  async function count(sql: string): Promise<number> {
    const client = new pg.Client({ connectionString: urls.superuser });
    await client.connect();
    try {
      return Number((await client.query<{ n: string }>(sql)).rows[0]!.n);
    } finally {
      await client.end();
    }
  }

  async function addMigration(tag: string, when: number, sql: string) {
    const journalPath = join(folder, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(journalPath, 'utf8')) as {
      entries: Record<string, unknown>[];
    };
    journal.entries.push({
      idx: journal.entries.length,
      version: '7',
      when,
      tag,
      breakpoints: true,
    });
    await writeFile(journalPath, JSON.stringify(journal, null, 2));
    await writeFile(join(folder, `${tag}.sql`), sql);
  }

  beforeAll(async () => {
    await admin(`CREATE DATABASE "${database}"`);
    await applyRoles(urls.superuser, testPasswords);
    folder = await mkdtemp(join(tmpdir(), 'sf-migrations-'));
    await cp(migrationsFolder, folder, { recursive: true });
  });

  afterAll(async () => {
    await rm(folder, { recursive: true, force: true });
    await admin(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
  });

  it('applies every migration on an empty database and says so', async () => {
    const lines: string[] = [];
    const plan = await applyMigrations(urls.migrate, folder, (l) => lines.push(l));
    const journal = await readJournal(folder);
    expect(plan.pending).toHaveLength(journal.length);
    expect(lines).toEqual([
      `${journal.length} migration(s) to apply: ${journal.map((x) => x.tag).join(', ')}`,
    ]);
  });

  it('applies a new migration on the next run (the upgrade case)', async () => {
    const journal = await readJournal(folder);
    await addMigration(
      '9001_upgrade_test',
      journal.at(-1)!.when + 1000,
      'CREATE TABLE app.upgrade_test (id int PRIMARY KEY);',
    );
    expect((await migrationStatus(urls.migrate, folder)).pending.map((x) => x.tag)).toEqual([
      '9001_upgrade_test',
    ]);
    const plan = await applyMigrations(urls.migrate, folder);
    expect(plan.pending.map((x) => x.tag)).toEqual(['9001_upgrade_test']);
    expect(
      await count("SELECT count(*) AS n FROM pg_tables WHERE tablename = 'upgrade_test'"),
    ).toBe(1);
  });

  it('stops before changing anything when a migration would be skipped', async () => {
    const before = await count('SELECT count(*) AS n FROM drizzle.__drizzle_migrations');
    const journal = await readJournal(folder);
    // Newer than 0026 but older than 9001, which already ran: drizzle alone would skip it.
    await addMigration(
      '9000_merged_late',
      journal.at(-2)!.when + 10,
      'CREATE TABLE app.merged_late (id int PRIMARY KEY);',
    );
    const run = applyMigrations(urls.migrate, folder);
    await expect(run).rejects.toBeInstanceOf(MigrationPlanError);
    await expect(run).rejects.toThrow(/9000_merged_late.*drizzle would skip it/s);
    expect(await count('SELECT count(*) AS n FROM drizzle.__drizzle_migrations')).toBe(before);
    expect(await count("SELECT count(*) AS n FROM pg_tables WHERE tablename = 'merged_late'")).toBe(
      0,
    );
  });

  it("runs an older version's migrations as a no-op on a newer database (rollback)", async () => {
    const lines: string[] = [];
    const plan = await applyMigrations(urls.migrate, migrationsFolder, (l) => lines.push(l));
    expect(plan.pending).toEqual([]);
    expect(plan.unknown).toHaveLength(1);
    expect(lines[0]).toMatch(
      /^warning: this database has 1 migration\(s\) that this version does not know/,
    );
  });
});
