import { REDACTED, redactText } from '../logging/index.js';

/** How the worker retries a failed delivery. */
export interface RetryPolicy {
  /** Attempts in total, the first one included. After the last one the row is given up. */
  maxAttempts: number;
  /** Delay before the second attempt; it doubles for each later one. */
  baseDelayMs: number;
  /** Upper bound for one delay. */
  maxDelayMs: number;
}

/**
 * 8 attempts, 30 s doubling to at most 1 hour: about 1 hour from the first try to the last,
 * which covers the 1-hour reset link and a short mail server outage.
 */
export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 8,
  baseDelayMs: 30_000,
  maxDelayMs: 60 * 60_000,
};

/**
 * Delay after failed attempt number `attempt` (1-based): exponential with "equal jitter", so the
 * delay is between half and all of `base * 2^(attempt - 1)`, capped at `maxDelayMs`. The jitter
 * spreads retries of many mails that failed together.
 */
export function retryDelayMs(
  attempt: number,
  policy: RetryPolicy,
  random: () => number = Math.random,
): number {
  const exponent = Math.max(0, attempt - 1);
  const ceiling = Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** exponent);
  const half = ceiling / 2;
  return Math.round(half + half * Math.min(1, Math.max(0, random())));
}

/**
 * When to try again after a failed attempt, or null to give up: the failure is permanent (the
 * server refused the recipient) or this was the last attempt.
 */
export function nextAttemptAt(
  attempt: number,
  permanent: boolean,
  now: Date,
  policy: RetryPolicy,
  random?: () => number,
): Date | null {
  if (permanent || attempt >= policy.maxAttempts) return null;
  return new Date(now.getTime() + retryDelayMs(attempt, policy, random));
}

const MAX_ERROR_LENGTH = 500;

/**
 * The text of a delivery failure, safe to store in `last_error` and to log: the mail's own
 * secrets (its address and one-time link) are cut out first, then the logging redaction removes
 * any other address, token or credential, and the result is capped at 500 characters.
 */
export function describeFailure(err: unknown, secrets: readonly string[]): string {
  let text = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  const { code, responseCode } = (err ?? {}) as { code?: unknown; responseCode?: unknown };
  if (typeof code === 'string' && !text.includes(code)) text += ` [${code}]`;
  if (typeof responseCode === 'number' && !text.includes(String(responseCode))) {
    text += ` [${responseCode}]`;
  }
  for (const secret of secrets) {
    if (secret.length > 0) text = text.split(secret).join(REDACTED);
  }
  text = redactText(text);
  return text.length > MAX_ERROR_LENGTH ? `${text.slice(0, MAX_ERROR_LENGTH - 1)}…` : text;
}
