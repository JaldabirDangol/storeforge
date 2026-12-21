import { ProblemException } from '../../platform/http/index.js';

const missing = (detail: string) =>
  new ProblemException({ status: 404, code: 'NOT_FOUND', title: 'Not Found', detail });
const conflict = (code: string, detail: string) =>
  new ProblemException({ status: 409, code, title: 'The return does not allow this', detail });
const invalid = (code: string, path: string, title: string) =>
  new ProblemException({ status: 422, code, title, errors: [{ path, code: code.toLowerCase() }] });

export const returnNotFound = () => missing('Return not found');
export const orderNotFound = () => missing('Order not found');
export const productNotFound = () => missing('Product not found');
export const photoNotFound = () => missing('Photo not found');

export const notAllowed = (detail: string) => conflict('RETURN_NOT_ALLOWED', detail);
export const invalidState = (detail: string) => conflict('INVALID_RETURN_STATE', detail);
export const photoLimit = () =>
  conflict('PHOTO_LIMIT_REACHED', 'This return already has the most photos allowed.');
export const paymentNotReceived = () =>
  conflict('PAYMENT_NOT_RECEIVED', 'Nothing was recorded as paid for this order.');

export const noFile = () => invalid('NO_FILE', 'file', 'Choose a photo');
export const unknownItem = () => invalid('UNKNOWN_ITEM', 'items', 'Not an item of this order');
export const tooMany = () =>
  invalid('QUANTITY_NOT_RETURNABLE', 'items', 'More than can be returned');
export const itemsMismatch = () =>
  invalid('ITEMS_MISMATCH', 'items', 'Say what happens to every item once');
export const refundTooHigh = () =>
  invalid('REFUND_TOO_HIGH', 'amount', 'More than can be refunded');
export const wrongCurrency = () =>
  invalid('CURRENCY_MISMATCH', 'amount.currency', 'Not the order’s currency');
