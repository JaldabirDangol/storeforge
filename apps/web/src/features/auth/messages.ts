import type { AuthFailure } from '../../server/auth-response';

/**
 * Plain-language messages for auth failures. Sign-in never says whether the
 * email or the password was wrong, so accounts cannot be probed.
 */
export function authErrorMessage(failure: AuthFailure): string {
  if (failure.code === 'API_UNREACHABLE') {
    return 'We could not reach StoreForge. Check your connection and try again.';
  }
  if (failure.status === 429) return 'Too many tries. Wait a minute, then try again.';
  switch (failure.code) {
    case 'INVALID_EMAIL_OR_PASSWORD':
    case 'INVALID_EMAIL':
    case 'INVALID_PASSWORD':
    case 'USER_NOT_FOUND':
      return 'That email and password do not match an account.';
    case 'EMAIL_NOT_VERIFIED':
      return 'Verify your email first: open the link we sent when you created your account.';
    case 'USER_ALREADY_EXISTS':
    case 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL':
      return 'An account with this email already exists. Sign in instead.';
    case 'PASSWORD_TOO_SHORT':
      return 'Use at least 10 characters.';
    case 'INVALID_TOKEN':
      return 'This link has expired or was already used. Ask for a new one.';
    case 'INVITATION_NOT_FOUND':
      return 'This invitation does not exist or was cancelled.';
    case 'YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION':
      return 'This invitation was sent to a different email address. Sign out, then sign in with that address.';
    default:
      return 'Something went wrong on our side. Try again in a moment.';
  }
}

/** Minimum staff password length (docs/security/authentication.md). */
export const MIN_PASSWORD_LENGTH = 10;

export function validateEmail(value: string): string | null {
  if (!value.trim()) return 'Enter your email address.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()))
    return 'Enter an email address like name@example.com.';
  return null;
}

export function validateNewPassword(value: string): string | null {
  if (value.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  return null;
}
