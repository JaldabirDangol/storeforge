/**
 * Prices are typed in major units ("1250.50") and sent as whole minor units (125050). No floating
 * point is used: the text is split at the decimal point.
 */
const MINOR_DIGITS: Record<string, number> = { NPR: 2, INR: 2, USD: 2, EUR: 2, JPY: 0 };

/** The store currency until the settings API (task 28) exposes it. */
export const DEFAULT_CURRENCY = 'NPR';

export function minorDigits(currency: string): number {
  return MINOR_DIGITS[currency] ?? 2;
}

/** Whole minor units for a typed price, or null when it is not a valid non-negative amount. */
export function parsePrice(text: string, currency: string): number | null {
  const cleaned = text.trim().replace(/,/g, '');
  const digits = minorDigits(currency);
  const pattern = digits === 0 ? /^\d+$/ : new RegExp(`^\\d+(\\.\\d{1,${digits}})?$`);
  if (!pattern.test(cleaned)) return null;
  const [whole = '0', fraction = ''] = cleaned.split('.');
  const amount = Number(whole + fraction.padEnd(digits, '0'));
  return Number.isSafeInteger(amount) ? amount : null;
}

/** The text to show in a price field for an amount: 125050 becomes "1250.50", 125000 "1250". */
export function formatPriceInput(amount: number, currency: string): string {
  const digits = minorDigits(currency);
  if (digits === 0) return String(amount);
  const text = String(amount).padStart(digits + 1, '0');
  const whole = text.slice(0, -digits);
  const fraction = text.slice(-digits).replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
}
