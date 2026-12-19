import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

/**
 * A 6-digit code has only a million values, so a plain hash of it could be reversed by trying
 * them all. The key is derived from the server secret with its own label, so it is never the key
 * that signs staff cookies.
 */
export function codeKey(serverSecret: string): Buffer {
  return createHmac('sha256', serverSecret).update('storeforge:shopper-login:v1').digest();
}

export function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/** Bound to the store and the code's row, so a stored value means nothing anywhere else. */
export function codeMac(key: Buffer, tenantId: string, tokenId: string, code: string): string {
  return createHmac('sha256', key).update(`${tenantId}:${tokenId}:${code}`).digest('hex');
}

export function macEquals(a: string, b: string): boolean {
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Stands in for an email or client address in a rate limit key. */
export function keyDigest(key: Buffer, value: string): string {
  return createHmac('sha256', key).update(value).digest('hex');
}

export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
