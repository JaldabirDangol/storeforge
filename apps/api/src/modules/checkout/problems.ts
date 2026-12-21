import { ProblemException } from '../../platform/http/index.js';

const problem = (status: number, code: string, title: string, detail?: string, path?: string) =>
  new ProblemException({
    status,
    code,
    title,
    ...(detail ? { detail } : {}),
    ...(path ? { errors: [{ path, code: code.toLowerCase() }] } : {}),
  });

export const cartEmpty = () => problem(409, 'CART_EMPTY', 'Your bag is empty');
export const itemUnavailable = () =>
  problem(409, 'ITEM_UNAVAILABLE', 'Item no longer available', 'Remove it from your bag.');
export const priceChanged = () =>
  problem(409, 'PRICE_CHANGED', 'The total changed', 'Check the new total and order again.');
export const amountTooLarge = () =>
  problem(422, 'AMOUNT_TOO_LARGE', 'The total of this order is too large');
export const deliveryUnavailable = () =>
  problem(
    422,
    'DELIVERY_UNAVAILABLE',
    'Delivery option not available',
    'Choose a delivery option for your address.',
    'rateId',
  );
export const paymentUnavailable = () =>
  problem(422, 'PAYMENT_UNAVAILABLE', 'Payment method not offered', undefined, 'paymentMethod');
export const emailRequired = () =>
  problem(422, 'EMAIL_REQUIRED', 'Email is required', undefined, 'email');
export const notCancellable = () =>
  problem(
    409,
    'ORDER_NOT_CANCELLABLE',
    'This order cannot be cancelled',
    'Only an order the store has not confirmed yet can be cancelled. Contact the store.',
  );
export const openOrders = () =>
  problem(
    409,
    'ACCOUNT_HAS_OPEN_ORDERS',
    'Orders are still open',
    'Wait until your orders are delivered and paid for, or cancelled, and returns and refunds are finished.',
  );
export const orderNotFound = () => problem(404, 'NOT_FOUND', 'Not Found', 'Order not found');
/** Says nothing about why, so a blocked sender cannot tell which detail to change. */
export const orderNotAccepted = () =>
  problem(
    422,
    'ORDER_NOT_ACCEPTED',
    'This order cannot be placed online',
    'Contact the store to order.',
  );
