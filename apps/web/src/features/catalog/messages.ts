/** Plain-English sentences for the catalog problem codes (docs/api/conventions.md). */
const MESSAGES: Record<string, string> = {
  NETWORK: 'We could not reach the server. Check your connection and try again.',
  UNAUTHENTICATED: 'Your session has ended. Sign in again to continue.',
  FORBIDDEN: 'You do not have permission to do that.',
  PERMISSION_DENIED: 'You do not have permission to do that.',
  NO_ACTIVE_BUSINESS: 'Choose a business before managing products.',
  NOT_FOUND: 'That item no longer exists. It may have been removed.',
  VALIDATION_FAILED: 'Some fields need attention. Fix the highlighted fields and try again.',
  PRECONDITION_FAILED:
    'This product was changed by someone else. Reload it, then apply your change again.',
  SLUG_TAKEN: 'That URL name is already used. Choose another.',
  SLUG_IN_USE: 'That URL name is already used. Choose another.',
  SKU_TAKEN: 'That SKU is already used by another variant.',
  CURRENCY_MISMATCH: 'Prices must use your store currency.',
  INVALID_COMPARE_AT_PRICE: 'The compare-at price must be higher than the price.',
  UNKNOWN_CATEGORY: 'One of the chosen categories no longer exists.',
  INVALID_PARENT: 'A category can only sit under a top-level category of this store.',
  CATEGORY_HAS_CHILDREN: 'Move or delete the subcategories first.',
  LAST_VARIANT: 'A product needs at least one variant.',
  OPTION_VALUE_IN_USE:
    'A variant still uses that option value. Remove or change the variant first.',
  OPTION_NAME_TAKEN: 'This product already has an option with that name.',
  VARIANT_EXISTS: 'A variant with those option values already exists.',
  NO_OPTIONS: 'This product has no options, so it has a single variant.',
  INVALID_OPTION_VALUES: 'Choose one value for every option.',
  TOO_MANY_VARIANTS: 'A product can have at most 100 variants.',
  PAYLOAD_TOO_LARGE: 'That file is too large. An image can be at most 10 MB.',
  UNSUPPORTED_IMAGE_TYPE: 'Only JPEG, PNG, WebP and AVIF images are accepted.',
  IMAGE_TOO_LARGE: 'That image has too many pixels. Make it smaller and try again.',
  INVALID_IMAGE: 'That file is not a readable image.',
  IMAGE_LIMIT_REACHED: 'A product can have at most 20 images.',
  IMAGE_ORDER_MISMATCH: 'The images changed. Reload the page and try again.',
  INSUFFICIENT_STOCK: 'There is not that much in stock, so nothing was changed.',
  NO_CHANGE: 'Stock already has that quantity.',
  NAME_TAKEN: 'A delivery zone with that name already exists.',
  STORE_NOT_CONFIGURED: 'The store is not set up yet.',
  UNKNOWN_RATE: 'That delivery rate no longer exists. Reload and try again.',
  RATE_LIMITED: 'Too many requests. Wait a moment and try again.',
  TOO_MANY_REQUESTS: 'Too many requests. Wait a moment and try again.',
};

export function problemMessage(code: string, status: number): string {
  const known = MESSAGES[code];
  if (known) return known;
  if (status === 401) return MESSAGES.UNAUTHENTICATED!;
  if (status === 403) return MESSAGES.FORBIDDEN!;
  if (status === 404) return MESSAGES.NOT_FOUND!;
  if (status === 412) return MESSAGES.PRECONDITION_FAILED!;
  if (status === 413) return MESSAGES.PAYLOAD_TOO_LARGE!;
  if (status === 429) return MESSAGES.RATE_LIMITED!;
  if (status >= 500) return 'Something went wrong on our side. Nothing was saved; try again.';
  return 'That did not work. Check the details and try again.';
}

/** Plain-English text for a Zod issue code the API reports per field. */
const FIELD_CODES: Record<string, string> = {
  too_small: 'Too short or too small.',
  too_big: 'Too long or too large.',
  invalid_type: 'Enter a value here.',
  invalid_format: 'This is not in the expected format.',
  custom: 'This value is not allowed.',
  unrecognized_keys: 'This field is not accepted.',
};

export function fieldMessage(code: string): string {
  return FIELD_CODES[code] ?? 'Check this value.';
}
