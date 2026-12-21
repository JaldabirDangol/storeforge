/**
 * The shopper sign-in numbers of docs/security/authentication.md (Issue 5) and the controls
 * checklist. Change them there first.
 */
export const CODE_TTL_MS = 10 * 60 * 1000;
/** Wrong tries that burn one code. */
export const CODE_MAX_ATTEMPTS = 5;
export const SESSION_IDLE_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000;

export interface RateRule {
  max: number;
  windowSeconds: number;
}

/** Codes mailed to one address at one store; further requests are dropped silently. */
export const CODES_PER_EMAIL: RateRule = { max: 3, windowSeconds: 15 * 60 };
/** Code requests from one client address; over it is 429. */
export const CODE_REQUESTS_PER_IP: RateRule = { max: 10, windowSeconds: 10 * 60 };
/** Tries at one store for one address, across all its codes; over it is 429. */
export const TRIES_PER_EMAIL: RateRule = { max: 10, windowSeconds: 60 * 60 };

/**
 * Text messages cost money and can be abused ("SMS pumping"), so they are limited harder than
 * mail: per number (over it, dropped silently), per client address (over it, 429), per account
 * for adding a number, and per store (SMS_HOURLY_LIMIT, SMS_DAILY_LIMIT).
 */
export const SMS_PER_NUMBER: { id: string; rule: RateRule }[] = [
  { id: 'resend', rule: { max: 1, windowSeconds: 60 } },
  { id: 'short', rule: { max: 3, windowSeconds: 15 * 60 } },
  { id: 'day', rule: { max: 6, windowSeconds: 24 * 60 * 60 } },
];
export const SMS_PER_IP: { id: string; rule: RateRule }[] = [
  { id: 'short', rule: { max: 5, windowSeconds: 10 * 60 } },
  { id: 'day', rule: { max: 20, windowSeconds: 24 * 60 * 60 } },
];
/** Codes one account may ask for to add a number or address. */
export const LINK_CODES_PER_ACCOUNT: RateRule = { max: 5, windowSeconds: 24 * 60 * 60 };
/** How recent a sign-in must be to change how the account signs in. */
export const FRESH_SIGN_IN_MS = 10 * 60 * 1000;
