/** What a redacted value is replaced with. Tests look for it to prove redaction ran. */
export const REDACTED = '[REDACTED]';

/**
 * Field names whose values never reach a log line (security controls checklist, "Never expose"):
 * passwords, tokens, cookies, sign-in codes, API keys, hashes, signatures, connection strings and
 * shopper personal data. Matched on the name lower-cased with `-` and `_` removed, so
 * `passwordHash`, `password_hash` and `Set-Cookie` are all caught.
 */
const SENSITIVE_NAME =
  /pass(word|wd)?$|passphrase|pwd|secret|token|authorization|cookie|session|apikey|^otp|^code$|hash|signature|hmac|credential|privatekey|databaseurl|connectionstring|dsn|email|phone|mobile|address|cardnumber|cvv|cvc|iban|accountnumber/;

/** Field names that look sensitive to the pattern above but are safe and useful in logs. */
const SAFE_NAMES = new Set(['problemcode', 'statuscode', 'requestid', 'tenantid', 'userid']);

export function isSensitiveName(name: string): boolean {
  const normalized = name.toLowerCase().replace(/[-_]/g, '');
  return !SAFE_NAMES.has(normalized) && SENSITIVE_NAME.test(normalized);
}

/** Secrets that can turn up inside free text: error messages, URLs, stack traces. */
const TEXT_RULES: [RegExp, string][] = [
  // postgres://user:password@host -> postgres://user:[REDACTED]@host
  [/\b([a-z][a-z0-9+.-]*:\/\/[^:/?#\s@]+):[^@/?#\s]+@/gi, `$1:${REDACTED}@`],
  // Better Auth puts the password-reset token in the path: /reset-password/<token>.
  [/(\/reset-password\/)(?!\[REDACTED\])[^/?#\s"']+/gi, `$1${REDACTED}`],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/g, `$1 ${REDACTED}`],
  // API keys (sk_org_...) and anything shaped like them.
  [/\bsk_[A-Za-z0-9_-]{6,}/g, REDACTED],
  // Cookie pairs: __Host-staff_session=abc, and the name=value pairs of a Cookie header.
  [/\b((?:__Host-|__Secure-)[\w.-]+)=[^;,\s]+/g, `$1=${REDACTED}`],
  // key=value or "key": "value" for sensitive names in query strings, JSON and messages.
  // (`code` is left out here: "status code 500" and SQLSTATE codes are useful in messages;
  // a `code` field in a logged object is still redacted by name.)
  [
    /\b([\w-]*(?:password|passwd|secret|token|api[_-]?key|session|otp|signature))(["']?\s*[:=]\s*["']?)[^"'&\s,;}]+/gi,
    `$1$2${REDACTED}`,
  ],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, REDACTED],
  // Phone numbers with a country code, such as +977 98XXXXXXXX.
  [/\+\d{1,3}[\s-]?\d[\d\s-]{6,14}\d/g, REDACTED],
];

/** Replaces secrets and personal data inside a string. */
export function redactText(text: string): string {
  let out = text;
  for (const [pattern, replacement] of TEXT_RULES) out = out.replace(pattern, replacement);
  return out;
}

const MAX_DEPTH = 8;

/**
 * A copy of `value` that is safe to log: values under sensitive field names are replaced with
 * {@link REDACTED}, strings are passed through {@link redactText}, errors keep only their name,
 * message, code and stack (redacted), and cycles and deep nesting are cut off.
 */
export function redact(value: unknown): unknown {
  return redactValue(value, 0, new WeakSet());
}

function redactValue(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (typeof value === 'string') return redactText(value);
  if (typeof value === 'bigint') return value.toString();
  if (value === null || typeof value !== 'object') {
    return typeof value === 'function' || typeof value === 'symbol' ? undefined : value;
  }
  if (seen.has(value)) return '[Circular]';
  if (depth >= MAX_DEPTH) return '[Truncated]';
  seen.add(value);

  if (value instanceof Error) {
    const { code } = value as { code?: unknown };
    return {
      name: value.name,
      message: redactText(value.message),
      ...(typeof code === 'string' || typeof code === 'number' ? { code } : {}),
      ...(value.stack !== undefined ? { stack: redactText(value.stack) } : {}),
    };
  }
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1, seen));

  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    out[key] = isSensitiveName(key) ? REDACTED : redactValue(item, depth + 1, seen);
  }
  return out;
}
