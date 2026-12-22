/**
 * Plain words for the account and sign-in errors, by the API's stable `code` (never its text).
 * Wording follows the web storefront (apps/web/src/features/account).
 */
import { isApiError, isNetworkError } from '@/api';

export type Channel = 'email' | 'phone';

/** " Try again in 2 minutes." from a Retry-After in seconds; empty without one. */
export function waitText(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return '';
  if (seconds < 60) return ` Try again in ${seconds} seconds.`;
  const minutes = Math.ceil(seconds / 60);
  return minutes > 1 ? ` Try again in ${minutes} minutes.` : ' Try again in a minute.';
}

const COMMON: Record<string, string> = {
  RATE_LIMITED: 'Too many attempts. Wait a while and try again.',
  SMS_NOT_AVAILABLE: 'Texts cannot be sent right now. Use your email address instead.',
  IDENTIFIER_IN_USE:
    'Another account at this store uses it. Sign in with it instead, or delete that account first.',
  EMAIL_ALREADY_SET: 'This account already has an email address.',
  LAST_SIGN_IN_METHOD: 'This number is your only way to sign in, so it cannot be removed.',
  ACCOUNT_HAS_OPEN_ORDERS:
    'An order is not yet delivered or paid for, or a refund is owed. You can delete the account once that is settled.',
};

/** The message for an error from a code request or a code check. */
export function accountErrorMessage(error: unknown, channel: Channel = 'email'): string {
  if (isNetworkError(error)) return 'No connection. Check your internet and try again.';
  if (!isApiError(error)) return 'Something went wrong. Try again.';
  if (error.code === 'INVALID_OR_EXPIRED_CODE') {
    return `That code is wrong, already used or expired. Check the newest ${
      channel === 'phone' ? 'text' : 'email'
    }, or send a new code.`;
  }
  if (error.code === 'VALIDATION_FAILED') {
    return channel === 'phone'
      ? 'Enter a Nepali mobile number, such as 98XXXXXXXX.'
      : 'Check the email address.';
  }
  const known = COMMON[error.code] ?? (error.isRateLimited ? COMMON.RATE_LIMITED : undefined);
  if (known) return known + (error.isRateLimited ? waitText(error.retryAfter) : '');
  if (error.isServerError) return 'Something went wrong on our side. Try again in a moment.';
  return 'Something went wrong. Try again.';
}
