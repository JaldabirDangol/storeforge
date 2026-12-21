/**
 * Copies of values from `@storeforge/contracts`. Importing them from there would bundle zod and
 * every schema into the app; constants.test.ts keeps the copies equal.
 */
import type { CheckoutRequest } from '@/api';

export const NEPAL_PROVINCES = [
  'Koshi',
  'Madhesh',
  'Bagmati',
  'Gandaki',
  'Lumbini',
  'Karnali',
  'Sudurpashchim',
] as const;
export type Province = (typeof NEPAL_PROVINCES)[number];

/** The header `GET /store/orders/{id}` and its pay route read the order's access token from. */
export const ORDER_TOKEN_HEADER = 'x-order-token';

export type PaymentMethod = CheckoutRequest['paymentMethod'];

export const PROVIDER_NAMES = { khalti: 'Khalti', esewa: 'eSewa' } as const;
export type OnlineMethod = keyof typeof PROVIDER_NAMES;

/** Whether a payment method sends the shopper to a provider's page. */
export function isOnlineMethod(method: string): method is OnlineMethod {
  return Object.hasOwn(PROVIDER_NAMES, method);
}

export const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  cod: 'Cash on delivery',
  bank_transfer: 'Bank transfer',
  khalti: 'Khalti',
  esewa: 'eSewa',
};

export function isProvince(value: string): value is Province {
  return (NEPAL_PROVINCES as readonly string[]).includes(value);
}
