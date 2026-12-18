/**
 * Request header that makes a `POST` safe to retry (API conventions, "Safety and stability").
 * Required on `POST /store/checkout`, payment and refund endpoints.
 */
export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';

/** Response header set to `true` when the body is a stored response replayed for a repeated key. */
export const IDEMPOTENT_REPLAYED_HEADER = 'Idempotent-Replayed';

/** Longest accepted `Idempotency-Key`. Clients should send a UUID. */
export const IDEMPOTENCY_KEY_MAX_LENGTH = 255;

/** Visible ASCII only, so the key is safe to store and compare byte for byte. */
export const IDEMPOTENCY_KEY_PATTERN = /^[\x21-\x7E]{1,255}$/;
