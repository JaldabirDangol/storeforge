/**
 * Money is stored and passed around as integers in minor units (paisa for NPR)
 * with an ISO 4217 currency code. No floating point is used on the way to the
 * formatted string.
 */
export interface Money {
  /** Integer amount in the currency's minor unit, e.g. 125000 = Rs 1,250. */
  amount: number | bigint;
  /** ISO 4217 code, e.g. "NPR". */
  currency: string;
}

/** True minus sign (U+2212): reads as "minus" and lines up with digits. */
const MINUS = '\u2212';
const DEFAULT_LOCALE = 'en-IN';

function minorDigits(currency: string): number {
  return (
    new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2
  );
}

/**
 * Formats money for display.
 *
 * - NPR is shown as `Rs 1,25,000` with Indian lakh grouping (`en-IN` by
 *   default). Paisa are shown only when present: `Rs 1,250.50`.
 * - Other currencies use Intl currency formatting for the locale, also hiding
 *   a zero fraction.
 * - Negative amounts start with a true minus sign: `−Rs 3,200`.
 */
export function formatMoney(money: Money, locale: string = DEFAULT_LOCALE): string {
  const { amount, currency } = money;
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new RangeError(`Invalid currency code: ${currency}`);
  }
  if (typeof amount === 'number' && !Number.isSafeInteger(amount)) {
    throw new RangeError(`Money amounts must be integer minor units, got ${amount}`);
  }

  const minor = BigInt(amount);
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  const digits = minorDigits(currency);
  const scale = 10n ** BigInt(digits);
  const major = abs / scale;
  const fraction = abs % scale;
  const decimal =
    digits > 0 && fraction !== 0n
      ? `${major}.${fraction.toString().padStart(digits, '0')}`
      : `${major}`;
  const fractionDigits = fraction === 0n ? 0 : digits;
  const sign = negative ? MINUS : '';
  // Intl accepts decimal strings, which keeps precision for very large amounts.
  const value = decimal as `${number}`;

  if (currency === 'NPR') {
    const number = new Intl.NumberFormat(locale, {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(value);
    return `${sign}Rs ${number}`;
  }

  const formatted = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
  return `${sign}${formatted}`;
}
