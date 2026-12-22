/**
 * Money display only. Amounts are integers in minor units with an ISO 4217 code, exactly as the
 * API sends them. The app never adds, discounts or converts money: totals, savings and delivery
 * come from the API.
 *
 * Mirrors packages/ui/src/lib/money.ts (the web storefront) so both show the same text:
 * `Rs 1,25,000` (lakh grouping), paisa only when present (`Rs 1,250.50`), a true minus sign
 * (`−Rs 3,200`). The grouping is done here rather than with Intl, because Hermes on Android and
 * iOS does not group `en-IN` the same way on every device.
 */

export interface Money {
  /** Integer amount in the currency's minor unit, e.g. 125000 = Rs 1,250. */
  amount: number | bigint;
  /** ISO 4217 code, e.g. "NPR". */
  currency: string;
}

const MINUS = '\u2212';
/** Currencies whose minor unit is not 1/100. */
const MINOR_DIGITS: Record<string, number> = {
  BHD: 3,
  IQD: 3,
  JOD: 3,
  KWD: 3,
  LYD: 3,
  OMR: 3,
  TND: 3,
  JPY: 0,
  KRW: 0,
  VND: 0,
  CLP: 0,
  ISK: 0,
  UGX: 0,
  XAF: 0,
  XOF: 0,
};
const SYMBOLS: Record<string, string> = {
  NPR: 'Rs',
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
  JPY: '¥',
  AUD: 'A$',
  CAD: 'CA$',
};

export type Grouping = 'lakh' | 'western';

function group(digits: string, grouping: Grouping): string {
  if (grouping === 'western' || digits.length <= 3) {
    return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${last3}`;
}

/**
 * Formats money for display.
 *
 * @param grouping `lakh` (default, as `en-IN`) or `western` (1,250,000).
 */
export function formatMoney(money: Money, grouping: Grouping = 'lakh'): string {
  const { amount, currency } = money;
  if (!/^[A-Z]{3}$/.test(currency)) throw new RangeError(`Invalid currency code: ${currency}`);
  if (typeof amount === 'number' && !Number.isSafeInteger(amount)) {
    throw new RangeError(`Money amounts must be integer minor units, got ${amount}`);
  }
  const minor = BigInt(amount);
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  const digits = MINOR_DIGITS[currency] ?? 2;
  // A loop, not `10n ** n`: a Babel transform may turn `**` into Math.pow, which rejects BigInt.
  let scale = 1n;
  for (let i = 0; i < digits; i++) scale *= 10n;
  const major = group((abs / scale).toString(), grouping);
  const fraction = abs % scale;
  const number =
    digits > 0 && fraction !== 0n ? `${major}.${fraction.toString().padStart(digits, '0')}` : major;
  const sign = negative ? MINUS : '';
  const symbol = SYMBOLS[currency];
  if (currency === 'NPR') return `${sign}Rs ${number}`;
  return symbol ? `${sign}${symbol}${number}` : `${sign}${currency} ${number}`;
}
