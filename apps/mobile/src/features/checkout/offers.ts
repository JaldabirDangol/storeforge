/**
 * Offers on a cart, quote or order, as the API sends them (`discounts`): money taken off, and
 * free-shipping entries whose amount is the delivery fee waived (already out of the delivery
 * price, so not subtracted again). Older orders carry only the single `discount` code.
 */
import type { components } from '@/api';

type AppliedOffer = components['schemas']['AppliedOffer'];

export interface OfferSplit {
  /** Taken off the items, each shown as a minus line. */
  deductions: AppliedOffer[];
  /** Delivery waived; shown as "Free" delivery with the offer's name. */
  freeShipping: AppliedOffer[];
}

export function splitOffers(
  discounts: readonly AppliedOffer[] | undefined,
  legacy?: { code: string; amount: AppliedOffer['amount'] } | null,
): OfferSplit {
  const list = discounts ?? [];
  const deductions = list.filter((o) => o.kind !== 'free_shipping');
  if (list.length === 0 && legacy) {
    deductions.push({ kind: 'code', name: legacy.code, amount: legacy.amount });
  }
  return { deductions, freeShipping: list.filter((o) => o.kind === 'free_shipping') };
}

const REFERRAL_REASONS: Record<string, string> = {
  disabled: 'Referral codes are not accepted right now.',
  sign_in: 'Sign in to use a referral code.',
  unknown_code: 'That referral code was not found.',
  own_code: 'You cannot use your own referral code.',
  not_first_order: 'Referral codes are for a first order only.',
  below_minimum: 'Your bag is below the minimum for a referral code.',
};

export function referralReason(refused: string | null | undefined): string | null {
  if (!refused) return null;
  return REFERRAL_REASONS[refused] ?? 'That referral code cannot be used.';
}
