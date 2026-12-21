import { createHash, randomBytes } from 'node:crypto';

/** Host-only, so one store can neither read nor plant another store's cart cookie. */
export const CART_COOKIE = '__Host-store_cart';

/** A cart lives this long after its last change. */
export const CART_TTL_SECONDS = 30 * 24 * 60 * 60;

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** 32 random bytes. Only its SHA-256 is stored. */
export const newCartToken = () => randomBytes(32).toString('base64url');

export const hashCartToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** The well-formed cart token of a Cookie header, or null. */
export function cartTokenFrom(cookieHeader: string | undefined): string | null {
  for (const part of cookieHeader?.split(';') ?? []) {
    const eq = part.indexOf('=');
    if (eq === -1 || part.slice(0, eq).trim() !== CART_COOKIE) continue;
    const value = part.slice(eq + 1).trim();
    return TOKEN_RE.test(value) ? value : null;
  }
  return null;
}

export const CART_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
} as const;
