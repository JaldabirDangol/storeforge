/**
 * The checkout form and the requests built from it. Pure, so it is tested on its own. Checks
 * here are only feedback for the shopper; the API decides (422 `VALIDATION_FAILED` with a
 * path per field).
 */
import type {
  CheckoutQuote,
  CheckoutQuoteRequest,
  CheckoutRequest,
  ProblemFieldError,
  SavedAddress,
} from '@/api';
import { isProvince, type PaymentMethod } from './constants';

export interface CheckoutForm {
  email: string;
  name: string;
  phone: string;
  province: string;
  district: string;
  municipality: string;
  street: string;
  landmark: string;
}

export type FormField = keyof CheckoutForm;

export const EMPTY_FORM: CheckoutForm = {
  email: '',
  name: '',
  phone: '',
  province: '',
  district: '',
  municipality: '',
  street: '',
  landmark: '',
};

export const CONTACT_FIELDS = ['email', 'name', 'phone'] as const satisfies readonly FormField[];
export const ADDRESS_FIELDS = [
  'province',
  'district',
  'municipality',
  'street',
  'landmark',
] as const satisfies readonly FormField[];

/** The form's fields as a saved address fills them (the email is kept). */
export function fieldsOfAddress(address: SavedAddress): Omit<CheckoutForm, 'email'> {
  return {
    name: address.name,
    phone: address.phone,
    province: address.province,
    district: address.district,
    municipality: address.municipality,
    street: address.street,
    landmark: address.landmark ?? '',
  };
}

/**
 * The quote request: the province and district once both are known (they choose the delivery
 * options), the chosen rate and the discount code being tried.
 */
export function buildQuoteRequest(input: {
  province: string;
  district: string;
  rateId: string | null;
  discountCode: string;
  redeemPoints?: number | null;
  referralCode?: string;
}): CheckoutQuoteRequest {
  const district = input.district.trim();
  const code = input.discountCode.trim();
  return {
    ...(isProvince(input.province) && district ? { province: input.province, district } : {}),
    ...(input.rateId ? { rateId: input.rateId } : {}),
    ...(code ? { discountCode: code } : {}),
    ...(input.redeemPoints && input.redeemPoints > 0 ? { redeemPoints: input.redeemPoints } : {}),
    ...(input.referralCode?.trim() ? { referralCode: input.referralCode.trim() } : {}),
  };
}

/** The method to send: the chosen one if the quote offers it, else the first offered. */
export function effectiveMethod(
  quote: Pick<CheckoutQuote, 'paymentMethods'> | null | undefined,
  chosen: PaymentMethod | null,
): PaymentMethod | null {
  if (!quote) return chosen;
  if (chosen && quote.paymentMethods.includes(chosen)) return chosen;
  return quote.paymentMethods[0] ?? null;
}

/** True when the form shows the email field: a guest, or an account without an address. */
export function needsEmail(quote: Pick<CheckoutQuote, 'accountEmail'>): boolean {
  return !quote.accountEmail;
}

/**
 * The order request. Every amount is the server's: `expectedTotal` is the quote's total, only
 * so the server can refuse with `PRICE_CHANGED` if it moved.
 */
export function buildCheckoutRequest(
  form: CheckoutForm,
  quote: CheckoutQuote,
  rateId: string,
  method: PaymentMethod,
): CheckoutRequest {
  const email = quote.accountEmail ?? form.email.trim();
  const landmark = form.landmark.trim();
  return {
    ...(email ? { email } : {}),
    name: form.name.trim(),
    phone: form.phone.trim(),
    province: form.province as CheckoutRequest['province'],
    district: form.district.trim(),
    municipality: form.municipality.trim(),
    street: form.street.trim(),
    ...(landmark ? { landmark } : {}),
    rateId,
    paymentMethod: method,
    ...(quote.discount ? { discountCode: quote.discount.code } : {}),
    // Only what the quote accepted: the points it applied, a referral code it did not refuse.
    ...(quote.loyalty && quote.loyalty.points > 0 ? { redeemPoints: quote.loyalty.points } : {}),
    ...(quote.referral && !quote.referral.refused ? { referralCode: quote.referral.code } : {}),
    expectedTotal: quote.total.amount,
  };
}

const REQUIRED: Record<Exclude<FormField, 'landmark'>, string> = {
  email: 'Enter your email address for order updates.',
  name: 'Enter the full name of the person receiving the order.',
  phone: 'Enter a phone number the courier can call.',
  province: 'Choose a province.',
  district: 'Enter your district.',
  municipality: 'Enter your municipality or rural municipality.',
  street: 'Enter your street, ward or area.',
};

const INVALID: Partial<Record<FormField, string>> = {
  email: 'Enter a valid email address, like name@example.com.',
  phone: 'Enter a phone number with digits only, like 9812345678.',
  name: 'Use at most 120 characters.',
  district: 'Use at most 80 characters.',
  municipality: 'Use at most 120 characters.',
  street: 'Use at most 200 characters.',
  landmark: 'Use at most 200 characters.',
};

export type FieldErrors = Partial<Record<FormField | 'rateId' | 'paymentMethod', string>>;

/** Quick checks before sending, so the shopper sees what is missing next to each field. */
export function checkForm(form: CheckoutForm, withEmail: boolean): FieldErrors {
  const errors: FieldErrors = {};
  for (const field of Object.keys(REQUIRED) as (keyof typeof REQUIRED)[]) {
    if (field === 'email' && !withEmail) continue;
    if (!form[field].trim()) errors[field] = REQUIRED[field];
  }
  if (withEmail && form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
    errors.email = INVALID.email;
  }
  if (form.phone.trim() && !/^\+?[0-9][0-9 -]{5,18}[0-9]$/.test(form.phone.trim())) {
    errors.phone = INVALID.phone;
  }
  return errors;
}

/** The API's field errors (`errors[].path`) as messages next to the fields. */
export function fieldErrorsFromApi(errors: readonly ProblemFieldError[]): FieldErrors {
  const out: FieldErrors = {};
  for (const { path, code } of errors) {
    const field = path.split(/[.[]/)[0] as FormField | 'rateId' | 'paymentMethod' | 'discountCode';
    if (field === 'discountCode') continue;
    if (field === 'rateId') out.rateId = 'Choose a delivery option for your address.';
    else if (field === 'paymentMethod') out.paymentMethod = 'Choose one of the payment methods.';
    else if (field in EMPTY_FORM) {
      const missing = code === 'too_small' || code === 'invalid_type' || code.endsWith('_required');
      out[field] =
        (missing && field !== 'landmark' ? REQUIRED[field] : INVALID[field]) ?? 'Check this field.';
    }
  }
  return out;
}

/** Why a discount code was refused (`discountError`, or the 422's `errors[0].code`). */
export const DISCOUNT_REASONS: Record<string, string> = {
  unknown_code: 'We could not find that code. Check the spelling.',
  disabled: 'That code is no longer offered.',
  not_started: 'That code is not active yet.',
  expired: 'That code has expired.',
  used_up: 'That code has been used up.',
  below_minimum: 'Your order is below the minimum for that code.',
  currency_mismatch: 'That code cannot be used with this store’s currency.',
  nothing_to_discount: 'That code does not apply to the items in your bag.',
};

export function discountReason(code: string | null | undefined): string | null {
  if (!code) return null;
  return DISCOUNT_REASONS[code] ?? 'That code cannot be used.';
}

/** Which step the shopper is on, for the progress indicator. */
export const STEPS = ['Contact', 'Address', 'Delivery', 'Payment', 'Review'];

export function currentStep(
  form: CheckoutForm,
  withEmail: boolean,
  rateId: string | null,
  method: PaymentMethod | null,
): number {
  const filled = (f: FormField) => form[f].trim().length > 0;
  if (!filled('name') || !filled('phone') || (withEmail && !filled('email'))) return 0;
  if (!filled('province') || !filled('district') || !filled('municipality') || !filled('street')) {
    return 1;
  }
  if (!rateId) return 2;
  if (!method) return 3;
  return 4;
}
