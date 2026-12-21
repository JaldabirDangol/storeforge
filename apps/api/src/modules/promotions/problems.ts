import type { ProblemFieldError } from '@storeforge/contracts';
import { ProblemException } from '../../platform/http/index.js';

export const notFound = () =>
  new ProblemException({
    status: 404,
    code: 'NOT_FOUND',
    title: 'Not Found',
    detail: 'Offer not found',
  });

export const inUse = () =>
  new ProblemException({
    status: 409,
    code: 'PROMOTION_IN_USE',
    title: 'Orders used this offer',
    detail: 'Switch the offer off instead of deleting it.',
  });

export const invalid = (errors: ProblemFieldError[]) =>
  new ProblemException({ status: 422, code: 'INVALID_PROMOTION', title: 'Invalid offer', errors });

export const tooMany = () =>
  new ProblemException({
    status: 409,
    code: 'TOO_MANY_PROMOTIONS',
    title: 'Too many offers',
    detail: 'Switch off or delete an offer before adding another.',
  });

/** The offers changed between pricing and placing the order. */
export const offersChanged = () =>
  new ProblemException({
    status: 409,
    code: 'PRICE_CHANGED',
    title: 'The total changed',
    detail: 'Check the new total and order again.',
  });
