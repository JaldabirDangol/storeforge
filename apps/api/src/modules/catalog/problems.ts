import { ifMatchTags } from '../../platform/http/if-match.js';
import type { ProblemFieldError } from '@storeforge/contracts';
import { ProblemException } from '../../platform/http/index.js';

export const notFound = (what: string) =>
  new ProblemException({
    status: 404,
    code: 'NOT_FOUND',
    title: 'Not Found',
    detail: `${what} not found`,
  });

export const conflict = (code: string, title: string, detail?: string) =>
  new ProblemException({ status: 409, code, title, ...(detail ? { detail } : {}) });

export const unprocessable = (code: string, title: string, errors: ProblemFieldError[]) =>
  new ProblemException({ status: 422, code, title, errors });

export const preconditionFailed = () =>
  new ProblemException({
    status: 412,
    code: 'PRECONDITION_FAILED',
    title: 'The product changed since you loaded it',
    detail: 'Reload the product and apply your change again.',
  });

interface PgErrorLike {
  code?: string;
  constraint?: string;
  cause?: unknown;
}

/** The Postgres error behind a Drizzle or driver error, if there is one. */
function pgError(err: unknown): PgErrorLike | undefined {
  let current: unknown = err;
  for (let i = 0; i < 4 && typeof current === 'object' && current !== null; i += 1) {
    const e = current as PgErrorLike;
    if (typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code)) return e;
    current = e.cause;
  }
  return undefined;
}

/**
 * Turns a unique-constraint failure into the 409 the client can act on. Anything else is
 * rethrown untouched (and becomes a bare 500).
 */
export function mapConstraintError(err: unknown, map: Record<string, ProblemException>): never {
  const pg = pgError(err);
  if (pg?.code === '23505' && pg.constraint) {
    const problem = map[pg.constraint];
    if (problem) throw problem;
  }
  throw err;
}

export const SLUG_TAKEN = (kind: string) =>
  conflict('SLUG_TAKEN', 'Slug already in use', `Another ${kind} already uses this slug.`);

/** Parses an `If-Match` header against the product version. Absent or `*` means unconditional. */
export function assertIfMatch(version: number, header: string | undefined): void {
  if (header === undefined || header.trim() === '*') return;
  const tags = ifMatchTags(header);
  if (!tags.includes(`"${version}"`)) throw preconditionFailed();
}

export const etagOf = (version: number) => `"${version}"`;
