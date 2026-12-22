/**
 * What a refused `POST /store/checkout` means for the shopper, by the API's `code`: the words,
 * which fields to mark, whether the quote must be fetched again and whether the bag needs a
 * look. Codes from docs/api/conventions.md (Checkout) and apps/api's checkout problems.
 */
import { isApiError, isNetworkError } from '@/api';
import { discountReason, fieldErrorsFromApi, type FieldErrors } from './form';

export interface PlaceFailure {
  message: string;
  fields: FieldErrors;
  discountError: string | null;
  /** Fetch the quote again: prices, delivery or payment methods may have changed. */
  requote: boolean;
  /** The bag changed (stock, availability, emptied): offer to go back to it. */
  reviewBag: boolean;
  /** The store refuses this order online: show its contact details. */
  contactStore: boolean;
}

const SAFE_RETRY = 'You will not be charged twice.';

export function describePlaceError(error: unknown): PlaceFailure {
  const base: PlaceFailure = {
    message: 'The order could not be placed. Please try again.',
    fields: {},
    discountError: null,
    requote: false,
    reviewBag: false,
    contactStore: false,
  };
  if (isNetworkError(error)) {
    return {
      ...base,
      message: `No connection. Tap Place order again when you are back online. ${SAFE_RETRY}`,
    };
  }
  if (!isApiError(error)) return base;
  switch (error.code) {
    case 'PRICE_CHANGED':
      return {
        ...base,
        message: 'The total changed. Check the updated summary, then place the order again.',
        requote: true,
      };
    case 'CART_EMPTY':
      return {
        ...base,
        message: 'Your bag is empty. If you just placed this order, check your orders.',
        reviewBag: true,
      };
    case 'ITEM_UNAVAILABLE':
      return {
        ...base,
        message: 'An item in your bag is no longer available. Review your bag to continue.',
        reviewBag: true,
        requote: true,
      };
    case 'INSUFFICIENT_STOCK':
      return {
        ...base,
        message: 'An item has less stock than you asked for. Review your bag to continue.',
        reviewBag: true,
        requote: true,
      };
    case 'DELIVERY_UNAVAILABLE':
      return {
        ...base,
        message: 'That delivery option is not available for your address. Choose another one.',
        fields: { rateId: 'Choose a delivery option for your address.' },
        requote: true,
      };
    case 'PAYMENT_UNAVAILABLE':
      return {
        ...base,
        message: 'That payment method is not offered right now. Choose another one.',
        fields: { paymentMethod: 'Choose one of the payment methods shown.' },
        requote: true,
      };
    case 'EMAIL_REQUIRED':
      return {
        ...base,
        message: 'Enter your email address so the store can send your order updates.',
        fields: { email: 'Enter your email address for order updates.' },
      };
    case 'DISCOUNT_NOT_APPLICABLE': {
      const reason = discountReason(
        error.errors.find((e) => e.path === 'discountCode')?.code ?? 'unknown',
      );
      return {
        ...base,
        message: 'The discount code cannot be used. Remove it or try another one.',
        discountError: reason,
        requote: true,
      };
    }
    case 'ORDER_NOT_ACCEPTED':
      return {
        ...base,
        message: 'This order cannot be placed online. Contact the store to order.',
        contactStore: true,
      };
    case 'VALIDATION_FAILED':
      return {
        ...base,
        message: 'Some details need a look. Check the marked fields.',
        fields: fieldErrorsFromApi(error.errors),
      };
    case 'IDEMPOTENCY_KEY_IN_PROGRESS':
      return {
        ...base,
        message: `Your order is still being placed. Wait a moment, then tap Place order again. ${SAFE_RETRY}`,
      };
    default:
      break;
  }
  if (error.isRateLimited) {
    const wait = error.retryAfter ? `${error.retryAfter} seconds` : 'a few minutes';
    return { ...base, message: `Too many tries. Wait ${wait}, then try again.` };
  }
  if (error.isServerError) {
    return {
      ...base,
      message: `Something went wrong on our side. Tap Place order again. ${SAFE_RETRY}`,
    };
  }
  return { ...base, message: error.detail ?? error.title ?? base.message };
}
