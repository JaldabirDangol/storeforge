import { isUuid, uuidv7 } from '@storeforge/db';
import { createHash } from 'node:crypto';
import type { StaffStore, ThrottleResult } from './staff-store.js';

/**
 * Sign-in limits per account, in one fixed window (the per-IP limit of Better Auth comes on top).
 *
 * A single counter per account would let anyone who knows a staff address lock its owner out
 * with a handful of wrong passwords. So:
 * - a device that has signed in to the account (or completed a password reset for it) carries a
 *   signed cookie and has its own counter, which strangers cannot touch;
 * - other devices are counted per account and client address first, and only then in a per
 *   account total, so one address can use up no more than its own share of the total.
 *
 * Guessing stays bounded: at most `account.max` tries per window from unknown devices, however
 * many addresses are used. What remains is that an attacker with `account.max / perAddress.max`
 * or more addresses can stop sign-ins from *new* devices for a window; known devices are not
 * affected, and a password reset makes a new device known.
 */
export const ACCOUNT_SIGN_IN_LIMIT = {
  windowSeconds: 15 * 60,
  perAddress: { max: 10 },
  account: { max: 50 },
  device: { max: 10 },
} as const;

/** Marks a device that has proven it can get into an account. No name, address or role in it. */
export const STAFF_DEVICE_COOKIE = '__Host-staff_device';
export const STAFF_DEVICE_SECONDS = 180 * 24 * 60 * 60;

const digest = (text: string) => createHash('sha256').update(text).digest('hex');
const accountOf = (email: string) => digest(email.trim().toLowerCase());

/** The value of a new device cookie for `email`; the cookie itself is signed by the caller. */
export function newDeviceValue(email: string, now = Date.now()): string {
  return `d1.${accountOf(email)}.${uuidv7()}.${now + STAFF_DEVICE_SECONDS * 1000}`;
}

/** The device id in a verified cookie value, if it was issued for this account and is current. */
export function deviceOf(value: unknown, email: string, now = Date.now()): string | undefined {
  if (typeof value !== 'string') return undefined;
  const [version, account, device, expires, ...rest] = value.split('.');
  const valid =
    version === 'd1' &&
    rest.length === 0 &&
    account === accountOf(email) &&
    isUuid(device) &&
    Number(expires) > now;
  return valid ? device : undefined;
}

export interface SignInThrottle extends ThrottleResult {
  /** True for the first refusal of a window, so a lockout is recorded once. */
  firstRefusal: boolean;
}

/** Counts one sign-in attempt. Keys hold hashes, never the email or client address. */
export async function consumeSignInAttempt(
  store: StaffStore,
  attempt: { email: string; ip: string; device: string | undefined },
): Promise<SignInThrottle> {
  const { windowSeconds, perAddress, account, device } = ACCOUNT_SIGN_IN_LIMIT;
  const id = accountOf(attempt.email);
  const counters = attempt.device
    ? [{ key: `staff-sign-in:device:${digest(`${id}:${attempt.device}`)}`, max: device.max }]
    : [
        { key: `staff-sign-in:address:${digest(`${id}:${attempt.ip}`)}`, max: perAddress.max },
        { key: `staff-sign-in:${id}`, max: account.max },
      ];
  for (const { key, max } of counters) {
    const { count, retryAfterSeconds } = await store.countInWindow(key, windowSeconds);
    if (count > max) return { allowed: false, firstRefusal: count === max + 1, retryAfterSeconds };
  }
  return { allowed: true, firstRefusal: false, retryAfterSeconds: 0 };
}
