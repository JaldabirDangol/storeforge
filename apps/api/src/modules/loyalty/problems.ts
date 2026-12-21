import { ProblemException } from '../../platform/http/index.js';

export const notRedeemable = () =>
  new ProblemException({
    status: 422,
    code: 'POINTS_NOT_REDEEMABLE',
    title: 'These points cannot be used',
    detail: 'The number of points is more than this order can use, or below the minimum.',
    errors: [{ path: 'redeemPoints', code: 'not_redeemable' }],
  });
