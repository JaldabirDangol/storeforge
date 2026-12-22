import { randomUUID } from 'expo-crypto';

/**
 * A new `Idempotency-Key` (UUID v4) for `POST /store/checkout` and the pay endpoints. Make one
 * key per user action and reuse it for retries of that same action, so a retry after a dropped
 * connection cannot place a second order (docs/api/conventions.md, "Idempotency keys").
 */
export function newIdempotencyKey(): string {
  const native = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto?.randomUUID;
  return native ? native.call(globalThis.crypto) : randomUUID();
}
