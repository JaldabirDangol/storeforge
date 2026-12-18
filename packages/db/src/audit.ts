import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { auditSqlPath } from './paths.js';

export interface AuditProblem {
  problem: string;
  detail: Record<string, unknown>;
}

/**
 * Runs sql/audit.sql. Every query in it must return zero rows; each row that comes back is a
 * problem. Run it after the migrations, in CI, as the superuser or the migration login.
 */
export async function runAudit(connectionString: string): Promise<AuditProblem[]> {
  const text = await readFile(auditSqlPath, 'utf8');
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    const result = (await client.query(text)) as pg.QueryResult | pg.QueryResult[];
    const results = Array.isArray(result) ? result : [result];
    return results.flatMap((r) =>
      (r.rows as Record<string, unknown>[]).map(({ problem, ...detail }) => ({
        problem: String(problem),
        detail,
      })),
    );
  } finally {
    await client.end();
  }
}

/** CLI: `node dist/audit.js`, using AUDIT_DATABASE_URL or MIGRATION_DATABASE_URL. Exit 1 on any problem. */
async function main(): Promise<void> {
  const url = process.env.AUDIT_DATABASE_URL ?? process.env.MIGRATION_DATABASE_URL;
  if (!url) {
    throw new Error('AUDIT_DATABASE_URL or MIGRATION_DATABASE_URL must be set');
  }
  const problems = await runAudit(url);
  for (const p of problems) {
    console.error(`AUDIT FAIL: ${p.problem} ${JSON.stringify(p.detail)}`);
  }
  if (problems.length > 0) {
    process.exitCode = 1;
  } else {
    console.log('audit passed: 0 problems');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
