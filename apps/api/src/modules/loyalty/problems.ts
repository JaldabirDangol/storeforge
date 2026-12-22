import { ProblemException } from '../../platform/http/index.js';

export const notRedeemable = () =>
  new ProblemException({
    status: 422,
    code: 'POINTS_NOT_REDEEMABLE',
    title: 'These points cannot be used',
    detail: 'The number of points is more than this order can use, or below the minimum.',
    errors: [{ path: 'redeemPoints', code: 'not_redeemable' }],
  });

export const adjustmentTooLarge = (balance: number) =>
  new ProblemException({
    status: 422,
    code: 'ADJUSTMENT_TOO_LARGE',
    title: 'More than the customer has',
    detail: `The balance is ${balance} points and cannot be taken below zero.`,
    errors: [{ path: 'points', code: 'too_big' }],
  });

export const programOff = () =>
  new ProblemException({
    status: 409,
    code: 'LOYALTY_OFF',
    title: 'Points are turned off',
    detail: 'This store has no loyalty program, so there are no points to adjust.',
  });

export const customerNotFound = () =>
  new ProblemException({
    status: 404,
    code: 'NOT_FOUND',
    title: 'Not found',
    detail: 'No such customer in this store.',
  });
