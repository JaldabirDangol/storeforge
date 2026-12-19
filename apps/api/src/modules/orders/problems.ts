import { ProblemException } from '../../platform/http/index.js';

export const notFound = () =>
  new ProblemException({
    status: 404,
    code: 'NOT_FOUND',
    title: 'Not Found',
    detail: 'Order not found',
  });

export const logoNotFound = () =>
  new ProblemException({
    status: 404,
    code: 'NOT_FOUND',
    title: 'Not Found',
    detail: 'Logo not found',
  });

export const invalidState = (detail: string) =>
  new ProblemException({
    status: 409,
    code: 'INVALID_ORDER_STATE',
    title: 'The order does not allow this',
    detail,
  });

export const referenceRequired = () =>
  new ProblemException({
    status: 422,
    code: 'REFERENCE_REQUIRED',
    title: 'Reference number required',
    errors: [{ path: 'reference', code: 'required' }],
  });

export const blockedContactNotFound = () =>
  new ProblemException({
    status: 404,
    code: 'NOT_FOUND',
    title: 'Not Found',
    detail: 'Entry not found',
  });
