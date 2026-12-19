/**
 * The test-ID check of docs/security/security-tests.md: every ID in the plan is named by a test,
 * or listed here with the reason it has none. A skipped test does not count.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '../../../..');

const gateways = 'No payment gateway or webhook route exists; gateways come after launch.';
const apiKeys = 'Business API keys are not part of the MVP (staff-auth.test.ts 5b checks that).';

/** IDs with no tagged test. Remove an entry when its test is written. */
const WITHOUT_TEST: Record<string, string> = {
  'SEC-AUTHZ-04': apiKeys,
  'SEC-TEN-03': apiKeys,
  'SEC-PRIV-05': apiKeys,
  'SEC-TEN-07': 'Caddy has no response cache in this install, so there is none to share.',
  'SEC-RLS-07': 'PgBouncer is not part of the stack.',
  'SEC-XSS-01': 'No rich text and no sanitizer: descriptions are plain text.',
  'SEC-XSS-02':
    'Not written: the browser case with a script planted in the database. SEC-HDR-01 and ' +
    'SEC-XSS-03 cover the CSP header and escaped output.',
  'SEC-WH-01': gateways,
  'SEC-WH-02': gateways,
  'SEC-WH-03': gateways,
  'SEC-WH-04': gateways,
  'SEC-WH-05': gateways,
  'SEC-WH-06': gateways,
  'SEC-WH-08': 'Not written. There are no provider secrets until gateways exist.',
  'SEC-OPS-04':
    'Run by infrastructure/scripts/smoke-test-production.sh (backup, restore, compare every ' +
    'table) in the release workflow. The monthly drill on a real VPS is manual.',
};

/** Checks that are CI steps, not test cases: the ID is named in a comment next to the step. */
const CI_STEPS = ['.github/workflows/ci.yml'];

function files(dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => {
    if (['node_modules', 'dist', 'test-results', 'playwright-report'].includes(e.name)) return [];
    const path = `${dir}/${e.name}`;
    if (e.isDirectory()) return files(path);
    return /\.(test|spec)\.tsx?$/.test(e.name) ? [path] : [];
  });
}

const read = (path: string) => readFileSync(join(root, path), 'utf8');
const ids = (text: string) => text.match(/SEC-[A-Z]+-\d\d/g) ?? [];

/**
 * The IDs in the names of `it`, `test` and `describe` calls (not `.skip` or `.todo`), and in
 * the names of table-driven cases (`['SEC-... name', input]`).
 */
function namedIds(source: string): string[] {
  const names = source.matchAll(
    /\b(?:it|test|describe)(?:\.each\([\s\S]*?\))?\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g,
  );
  const cases = source.matchAll(/\[\s*(['"`])(SEC-[A-Z]+-\d\d [^'"`\n]*)\1/g);
  return [...names, ...cases].flatMap((m) => ids(m[2]!));
}

describe('security test IDs', () => {
  const planned = [
    ...new Set(ids(read('docs/security/security-tests.md').replaceAll(/^(?!\| SEC-).*$/gm, ''))),
  ].filter(Boolean);
  const tested = new Set([
    ...['apps', 'packages', 'tests'].flatMap(files).flatMap((f) => namedIds(read(f))),
    ...CI_STEPS.flatMap((f) => ids(read(f))),
  ]);

  it('every ID in the plan has a test or a stated reason', () => {
    expect(planned.length).toBeGreaterThan(70);
    expect(planned.filter((id) => !tested.has(id) && !(id in WITHOUT_TEST))).toEqual([]);
  });

  it('no stated reason outlives its test or its plan entry', () => {
    const stale = Object.keys(WITHOUT_TEST).filter((id) => tested.has(id) || !planned.includes(id));
    expect(stale).toEqual([]);
  });
});
