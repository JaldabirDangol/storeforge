import { ProblemException } from '../../platform/http/index.js';

const problem = (status: number, code: string, title: string, detail?: string) =>
  new ProblemException({ status, code, title, ...(detail ? { detail } : {}) });

export const notFound = (what: string) =>
  problem(404, 'NOT_FOUND', 'Not Found', `${what} not found`);

export const insufficientStock = (available: number) =>
  new ProblemException({
    status: 409,
    code: 'INSUFFICIENT_STOCK',
    title: 'Not enough stock',
    detail: available > 0 ? `Only ${available} left.` : 'This item is out of stock.',
    errors: [{ path: 'quantity', code: 'too_big' }],
  });

export const itemUnavailable = () =>
  problem(409, 'ITEM_UNAVAILABLE', 'Item no longer available', 'Remove it from the cart.');

export const cartLimit = (code: string, detail: string) =>
  problem(422, code, 'Cart limit reached', detail);
