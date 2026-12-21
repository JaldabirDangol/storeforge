/** The points arithmetic, in integers. No database, no floating point. */

/** A part of an order, as `num / den` with `0 <= num <= den`. */
export interface Fraction {
  num: number;
  den: number;
}

export const NOTHING: Fraction = { num: 0, den: 1 };
export const ALL: Fraction = { num: 1, den: 1 };

export function fraction(num: number, den: number): Fraction {
  return den <= 0 ? NOTHING : { num: Math.max(0, Math.min(num, den)), den };
}

/** `floor(value * part)`. */
export function partOf(value: number, { num, den }: Fraction): number {
  return Number((BigInt(value) * BigInt(num)) / BigInt(den));
}

/** `floor(value * (1 - part))`. */
export function restOf(value: number, { num, den }: Fraction): number {
  return Number((BigInt(value) * BigInt(den - num)) / BigInt(den));
}

export function earnedPoints(goods: number, spendPerPoint: number): number {
  return Math.floor(goods / spendPerPoint);
}

export interface RedemptionRules {
  pointValue: number;
  minRedeemPoints: number;
  maxRedeemPercent: number;
}

/**
 * The most points one order can use: no more than the balance, and worth no more than the
 * allowed percentage of the goods (delivery is never paid with points). 0 below the minimum.
 */
export function maxRedeemable(balance: number, goods: number, rules: RedemptionRules): number {
  const cap = (BigInt(goods) * BigInt(rules.maxRedeemPercent)) / 100n;
  const points = Math.max(0, Math.min(balance, Number(cap / BigInt(rules.pointValue))));
  return points >= Math.max(1, rules.minRedeemPoints) ? points : 0;
}

/** True when `points` may be spent on an order of `goods`. */
export function canRedeem(
  points: number,
  balance: number,
  goods: number,
  rules: RedemptionRules,
): boolean {
  return (
    points >= Math.max(1, rules.minRedeemPoints) && points <= maxRedeemable(balance, goods, rules)
  );
}
