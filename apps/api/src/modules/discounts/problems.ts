import type { ProblemFieldError } from '@storeforge/contracts';
import { ProblemException } from '../../platform/http/index.js';
import type { DiscountRefusal } from './evaluate.js';

export const notFound = () =>
  new ProblemException({
    status: 404,
    code: 'NOT_FOUND',
    title: 'Not Found',
    detail: 'Discount code not found',
  });

export const conflict = (code: string, title: string, detail?: string) =>
  new ProblemException({ status: 409, code, title, ...(detail ? { detail } : {}) });

export const unprocessable = (code: string, title: string, errors: ProblemFieldError[]) =>
  new ProblemException({ status: 422, code, title, errors });

const REFUSALS: Record<DiscountRefusal | 'unknown_code', string> = {
  unknown_code: 'This discount code does not exist.',
  disabled: 'This discount code is no longer available.',
  not_started: 'This discount code cannot be used yet.',
  expired: 'This discount code has expired.',
  used_up: 'This discount code has been used up.',
  currency_mismatch: 'This discount code does not apply to this currency.',
  below_minimum: 'The order is below the minimum for this discount code.',
  nothing_to_discount: 'This discount code takes nothing off this order.',
  already_used: 'You have already used this discount code.',
  not_first_order: 'This discount code is only for a first order.',
};

/** 422 an order cannot use the code; `errors[0].code` is the machine reason. */
export const discountRefused = (reason: DiscountRefusal | 'unknown_code') =>
  new ProblemException({
    status: 422,
    code: 'DISCOUNT_NOT_APPLICABLE',
    title: 'Discount code cannot be used',
    detail: REFUSALS[reason],
    errors: [{ path: 'discountCode', code: reason }],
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
