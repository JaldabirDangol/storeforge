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
