import type { ProblemFieldError } from '@storeforge/contracts';
import { ProblemException } from '../../platform/http/index.js';

export const notFound = (what: string) =>
  new ProblemException({
    status: 404,
    code: 'NOT_FOUND',
    title: 'Not Found',
    detail: `${what} not found`,
  });

/** 409: the change would take stock below zero (or above the limit). */
export const insufficientStock = (detail: string, errors?: ProblemFieldError[]) =>
  new ProblemException({
    status: 409,
    code: 'INSUFFICIENT_STOCK',
    title: 'Not enough stock',
    detail,
    ...(errors ? { errors } : {}),
  });

interface PgErrorLike {
  code?: string;
  constraint?: string;
  cause?: unknown;
}

/** The Postgres error behind a Drizzle or driver error, if there is one. */
export function pgError(err: unknown): PgErrorLike | undefined {
  let current: unknown = err;
  for (let i = 0; i < 4 && typeof current === 'object' && current !== null; i += 1) {
    const e = current as PgErrorLike;
    if (typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code)) return e;
    current = e.cause;
  }
  return undefined;
}

export const unprocessable = (code: string, title: string, errors: ProblemFieldError[]) =>
  new ProblemException({ status: 422, code, title, errors });
