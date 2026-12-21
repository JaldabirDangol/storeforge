import { ProblemException } from '../../platform/http/index.js';

const problem = (status: number, code: string, title: string, detail: string) =>
  new ProblemException({ status, code, title, detail });

export const orderNotFound = () => problem(404, 'NOT_FOUND', 'Not Found', 'Order not found');
export const paymentNotFound = () => problem(404, 'NOT_FOUND', 'Not Found', 'Payment not found');
export const refundNotFound = () => problem(404, 'NOT_FOUND', 'Not Found', 'Refund not found');
export const notPayable = () =>
  problem(
    409,
    'PAYMENT_NOT_POSSIBLE',
    'This order cannot be paid online',
    'It is cancelled, or the time to pay it has passed, or online payment is off.',
  );
export const notInReview = () =>
  problem(409, 'PAYMENT_NOT_IN_REVIEW', 'This payment needs no decision', 'Reload the page.');
export const paymentPending = () =>
  problem(
    409,
    'PAYMENT_PENDING',
    'A payment is still being processed',
    'Do not pay again yet. Check this order again in a while.',
  );
export const tooManyAttempts = () =>
  problem(409, 'PAYMENT_TOO_MANY_ATTEMPTS', 'Too many payment attempts', 'Contact the store.');
export const providerDown = () =>
  problem(
    502,
    'PAYMENT_PROVIDER_UNAVAILABLE',
    'The payment service did not answer',
    'Try again in a moment.',
  );
export const refundNotSendable = (detail: string) =>
  problem(409, 'REFUND_NOT_SENDABLE', 'This refund cannot be sent from here', detail);
export const providerNotConfigured = () =>
  new ProblemException({
    status: 422,
    code: 'PAYMENT_PROVIDER_UNAVAILABLE',
    title: 'This provider is not set up on the server',
    errors: [{ path: 'enabled', code: 'not_configured' }],
  });
export const noPaymentMethod = () =>
  new ProblemException({
    status: 422,
    code: 'NO_PAYMENT_METHOD',
    title: 'Shoppers need a way to pay',
    errors: [{ path: 'enabled', code: 'no_payment_method' }],
  });
