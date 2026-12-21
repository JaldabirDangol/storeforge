/**
 * Feedback-only checks for what a shopper types to sign in. The API normalises and decides; these
 * only catch an obvious slip before a request is spent on it.
 */
import { normalizeNepaliMobile } from '@storeforge/contracts';

/** Null when it looks like an email address, otherwise what to fix. */
export function emailProblem(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return 'Enter your email address.';
  if (trimmed.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return 'Check the email address, for example name@example.com.';
  }
  return null;
}

/** Null when it is a Nepali mobile number in any usual spelling, otherwise what to fix. */
export function phoneProblem(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return 'Enter your mobile number.';
  if (normalizeNepaliMobile(trimmed) === null) {
    return 'Enter a Nepali mobile number, such as 98XXXXXXXX.';
  }
  return null;
}

/** `+9779841234567` shown as `+977 984-1234567`; anything else as it is. */
export function displayPhone(value: string | null | undefined): string {
  if (!value) return '';
  const normalized = normalizeNepaliMobile(value);
  if (!normalized) return value;
  const local = normalized.slice(4);
  return `+977 ${local.slice(0, 3)}-${local.slice(3)}`;
}
