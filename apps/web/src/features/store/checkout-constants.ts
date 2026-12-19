/**
 * Copies of two values from `@storeforge/contracts`. Importing them from there would ship zod
 * and every schema to shoppers; `checkout-constants.test.ts` keeps the copies equal.
 */
export const NEPAL_PROVINCES = [
  'Koshi',
  'Madhesh',
  'Bagmati',
  'Gandaki',
  'Lumbini',
  'Karnali',
  'Sudurpashchim',
] as const;

export const ORDER_TOKEN_HEADER = 'x-order-token';
