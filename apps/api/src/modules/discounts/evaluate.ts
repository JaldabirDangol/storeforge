import type { DiscountStatus, DiscountType } from '@storeforge/contracts';

/** The parts of a discount that decide whether it applies and what it takes off. */
export interface DiscountRules {
  type: DiscountType;
  percentOff: number | null;
  amountOff: number | null;
  currency: string;
  minOrderAmount: number | null;
  startsAt: Date | null;
  endsAt: Date | null;
  usageLimit: number | null;
  usedCount: number;
  active: boolean;
  perCustomerLimit?: number | null;
  firstOrderOnly?: boolean;
}

/** What the customer's earlier orders (not cancelled) say; absent for an unknown visitor. */
export interface CustomerHistory {
  orders: number;
  /** How many of them used this code. */
  uses: number;
}

export type DiscountRefusal =
  | 'disabled'
  | 'not_started'
  | 'expired'
  | 'used_up'
  | 'currency_mismatch'
  | 'below_minimum'
  | 'nothing_to_discount'
  | 'already_used'
  | 'not_first_order';

export type DiscountEvaluation =
  { ok: true; amount: number } | { ok: false; reason: DiscountRefusal };

/** Where the code stands, whatever the order: the window includes `startsAt` and not `endsAt`. */
export function discountStatus(rules: DiscountRules, now: Date): DiscountStatus {
  if (!rules.active) return 'disabled';
  if (rules.endsAt && now >= rules.endsAt) return 'expired';
  if (rules.usageLimit !== null && rules.usedCount >= rules.usageLimit) return 'used_up';
  if (rules.startsAt && now < rules.startsAt) return 'scheduled';
  return 'active';
}

/**
 * What the code takes off an order whose items cost `subtotal` (minor units, after automatic
 * offers). A percentage is rounded down to a whole minor unit, and a fixed amount never takes off
 * more than the subtotal. A free delivery code takes off `delivery`; before a delivery option is
 * chosen (`delivery` null) it is accepted with 0. Pure: every figure comes from the caller.
 */
export function evaluateDiscount(
  rules: DiscountRules,
  order: { subtotal: number; currency: string; delivery?: number | null },
  now: Date,
  history?: CustomerHistory,
): DiscountEvaluation {
  if (!Number.isSafeInteger(order.subtotal) || order.subtotal < 0) {
    throw new RangeError('Subtotal must be a non-negative whole number of minor units');
  }
  const status = discountStatus(rules, now);
  if (status !== 'active') {
    return { ok: false, reason: status === 'scheduled' ? 'not_started' : status };
  }
  if (order.currency !== rules.currency) return { ok: false, reason: 'currency_mismatch' };
  if (rules.minOrderAmount !== null && order.subtotal < rules.minOrderAmount) {
    return { ok: false, reason: 'below_minimum' };
  }
  if (history) {
    if (rules.firstOrderOnly && history.orders > 0) return { ok: false, reason: 'not_first_order' };
    const limit = rules.perCustomerLimit;
    if (limit !== null && limit !== undefined && history.uses >= limit) {
      return { ok: false, reason: 'already_used' };
    }
  }
  if (rules.type === 'free_shipping') {
    const { delivery } = order;
    if (delivery === null || delivery === undefined) return { ok: true, amount: 0 };
    return delivery > 0
      ? { ok: true, amount: delivery }
      : { ok: false, reason: 'nothing_to_discount' };
  }
  const amount =
    rules.type === 'percent'
      ? // BigInt: subtotal * percent can pass the exact range of a number.
        Number((BigInt(order.subtotal) * BigInt(rules.percentOff ?? 0)) / 100n)
      : Math.min(rules.amountOff ?? 0, order.subtotal);
  return amount > 0 ? { ok: true, amount } : { ok: false, reason: 'nothing_to_discount' };
}
