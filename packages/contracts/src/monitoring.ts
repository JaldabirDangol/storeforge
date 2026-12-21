/**
 * Error reporting to any service that takes Sentry envelopes (Sentry itself, GlitchTip and
 * others), used by the api, the worker, the web server and the browser. No dependencies.
 *
 * Privacy by construction: an event holds the error's type, its scrubbed message, scrubbed stack
 * frames and the few tags the caller names. No request bodies, headers, cookies, query strings,
 * user, IP address or breadcrumbs are ever collected.
 *
 * Protocol: https://develop.sentry.dev/sdk/data-model/envelopes/ and
 * https://develop.sentry.dev/sdk/foundations/transport/authentication/
 *
 * Imported as `@storeforge/contracts/monitoring`, so the browser gets only this file.
 */

export interface Dsn {
  /** Where envelopes are posted, with the public key in the query string. */
  url: string;
  /** Scheme and host, for the Content-Security-Policy `connect-src`. */
  origin: string;
}

interface UrlLike {
  protocol: string;
  username: string;
  host: string;
  origin: string;
  pathname: string;
}

interface Platform {
  URL: new (url: string) => UrlLike;
  fetch?: (
    url: string,
    init: Record<string, unknown>,
  ) => Promise<{ status: number; headers: { get(name: string): string | null } }>;
  crypto: { getRandomValues<T extends Uint8Array>(array: T): T };
}
const platform = globalThis as unknown as Platform;

const CLIENT = 'storeforge/1.0';

/** `https://<key>@host[/path]/<project>`; null when it is not one. */
export function parseDsn(dsn: string | undefined | null): Dsn | null {
  if (!dsn) return null;
  let url: UrlLike;
  try {
    url = new platform.URL(dsn.trim());
  } catch {
    return null;
  }
  const slash = url.pathname.lastIndexOf('/');
  const path = url.pathname.slice(0, slash);
  const project = url.pathname.slice(slash + 1);
  if (!/^https?:$/.test(url.protocol) || !url.username || !/^[A-Za-z0-9_-]+$/.test(project)) {
    return null;
  }
  const query = `sentry_key=${url.username}&sentry_version=7&sentry_client=${CLIENT}`;
  return { url: `${url.origin}${path}/api/${project}/envelope/?${query}`, origin: url.origin };
}

const HIDDEN = '[removed]';
const MAX_MESSAGE = 500;

const RULES: [RegExp, string][] = [
  // Credentials and query strings in URLs.
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^/\s@"']*@/gi, `$1${HIDDEN}@`],
  [/([\w/.%-])\?[^\s"'):]*=[^\s"'):]*/g, '$1'],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/g, `$1 ${HIDDEN}`],
  [/\bsk_[A-Za-z0-9_-]{6,}/g, HIDDEN],
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_.-]+/g, HIDDEN],
  [/\b((?:__Host-|__Secure-)[\w.-]+)=[^;,\s]+/g, `$1=${HIDDEN}`],
  [
    /\b([\w-]*(?:password|passwd|secret|token|api[_-]?key|session|cookie|otp|signature|dsn))(["']?\s*[:=]\s*["']?)[^"'&\s,;}]+/gi,
    `$1$2${HIDDEN}`,
  ],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, HIDDEN],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, ':id'],
  // Phone numbers (with or without a country code) and any other long run of digits.
  [/\+?\d[\d\s-]{5,}\d/g, HIDDEN],
  // Long mixed strings are tokens: they hold letters and digits.
  [/\b(?=[A-Za-z_-]*\d)(?=[\d_-]*[A-Za-z])[A-Za-z0-9_-]{20,}\b/g, HIDDEN],
];

/** Quoted text that is not a plain identifier is likely someone's input. */
const QUOTED = /(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1/g;
const IDENTIFIER = /^[A-Za-z_$#][\w$#.[\]()<>-]{0,60}$/;

/** Removes secrets and personal data from an error message. */
export function scrubText(text: string, { everyQuote = false } = {}): string {
  // Drizzle appends the statement and every bound value (names, addresses) to the message.
  if (/Failed query:/.test(text)) return 'Failed query (statement and values removed)';
  let out = text.slice(0, 4_000);
  out = out.replace(QUOTED, (all, quote: string, inner: string) =>
    !everyQuote && IDENTIFIER.test(inner) ? all : `${quote}${HIDDEN}${quote}`,
  );
  for (const [pattern, replacement] of RULES) out = out.replace(pattern, replacement);
  return out.slice(0, MAX_MESSAGE);
}

/** A request path without query or fragment, with ids and one-time tokens replaced. */
export function scrubPath(path: string): string {
  return (path.split(/[?#]/, 1)[0] ?? '')
    .split('/')
    .map((part, i, parts) => {
      if (['reset-password', 'accept-invitation'].includes(parts[i - 1] ?? '')) return ':id';
      if (/^[0-9a-f-]{32,36}$/i.test(part)) return ':id';
      if (part.length >= 20 && /\d/.test(part) && /[A-Z_]/.test(part)) return ':token';
      return /@|%40|\d{7,}/.test(part) ? HIDDEN : part;
    })
    .join('/');
}

export interface Frame {
  filename: string;
  function?: string;
  lineno: number;
  colno: number;
  in_app: boolean;
}

// V8: "    at name (file:1:2)" or "    at file:1:2". Firefox and Safari: "name@file:1:2".
const V8_FRAME = /^\s*at (?:(.*?) \((.*):(\d+):(\d+)\)|(.*):(\d+):(\d+))\s*$/;
const GECKO_FRAME = /^([^@\s]*)@(.*):(\d+):(\d+)$/;

/** Stack frames, oldest first as the protocol wants. The message lines are never included. */
export function parseStack(stack: string, message = ''): Frame[] {
  const text = message ? stack.split(message).join('') : stack;
  const frames: Frame[] = [];
  for (const line of text.split('\n')) {
    const v8 = V8_FRAME.exec(line);
    const gecko = v8 ? null : GECKO_FRAME.exec(line);
    if (!v8 && !gecko) continue;
    const name = v8 ? v8[1] : gecko![1];
    const file = (v8 ? (v8[2] ?? v8[5]) : gecko![2])!;
    const lineno = Number(v8 ? (v8[3] ?? v8[6]) : gecko![3]);
    const colno = Number(v8 ? (v8[4] ?? v8[7]) : gecko![4]);
    const filename = (file.split(/[?#]/, 1)[0] ?? '').replace(
      /^(?:file:\/\/)?\/.*?\/(?=(?:apps|packages|node_modules)\/)/,
      '',
    );
    frames.push({
      filename: filename.slice(0, 300),
      ...(name ? { function: name.slice(0, 200) } : {}),
      lineno,
      colno,
      in_app: !/node_modules|^node:/.test(filename),
    });
  }
  return frames.slice(0, 50).reverse();
}

interface ExceptionValue {
  type: string;
  value: string;
  stacktrace?: { frames: Frame[] };
}

export interface CaptureContext {
  /** Short, non-personal facts such as the request id or route pattern. */
  tags?: Record<string, string | undefined>;
  level?: 'fatal' | 'error' | 'warning';
  /** The route or page the error happened on; scrubbed again here. */
  transaction?: string;
}

function exceptionOf(error: unknown): ExceptionValue {
  if (error instanceof Error) {
    // Database errors quote the offending input.
    const everyQuote = 'severity' in error;
    const frames = error.stack ? parseStack(error.stack, error.message) : [];
    return {
      type: error.name || 'Error',
      value: scrubText(error.message, { everyQuote }),
      ...(frames.length > 0 ? { stacktrace: { frames } } : {}),
    };
  }
  // Anything else that was thrown may hold anything: only text is read, and scrubbed.
  return {
    type: 'NonError',
    value: typeof error === 'string' ? scrubText(error) : `thrown ${typeof error}`,
  };
}

/** The error and its causes, oldest cause first. */
function exceptionChain(error: unknown): ExceptionValue[] {
  const chain: ExceptionValue[] = [];
  let current = error;
  while (current !== undefined && current !== null && chain.length < 4) {
    chain.unshift(exceptionOf(current));
    current = current instanceof Error ? current.cause : undefined;
  }
  return chain.length > 0 ? chain : [exceptionOf(String(error))];
}

export interface ReporterOptions {
  dsn: string | undefined | null;
  runtime: 'api' | 'worker' | 'web' | 'browser';
  environment?: string;
  release?: string;
  /** A burst of one failure must not flood the service. */
  maxPerMinute?: number;
  /** Extra settings for fetch (the browser omits credentials and the referrer). */
  init?: Record<string, unknown>;
}

export interface Reporter {
  readonly enabled: boolean;
  /** Never throws and never waits. */
  capture(error: unknown, context?: CaptureContext): void;
  /** Waits for events on their way, for at most `timeoutMs`. */
  flush(timeoutMs: number): Promise<void>;
}

function eventId(): string {
  const bytes = platform.crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Envelope item lengths are in bytes. */
function byteLength(text: string): number {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/** A reporter that does nothing when no valid DSN is set. */
export function createReporter(options: ReporterOptions): Reporter {
  const dsn = parseDsn(options.dsn);
  const max = options.maxPerMinute ?? 30;
  const pending = new Set<Promise<void>>();
  let windowStart = 0;
  let sent = 0;
  let pausedUntil = 0;

  function capture(error: unknown, context: CaptureContext = {}): void {
    if (!dsn || !platform.fetch) return;
    try {
      const now = Date.now();
      if (now < pausedUntil) return;
      if (now - windowStart >= 60_000) {
        windowStart = now;
        sent = 0;
      }
      if (sent >= max) return;
      sent += 1;

      const id = eventId();
      const tags: Record<string, string> = { runtime: options.runtime };
      for (const [key, value] of Object.entries(context.tags ?? {})) {
        if (value !== undefined) tags[key] = value.slice(0, 199);
      }
      const event = JSON.stringify({
        event_id: id,
        timestamp: now / 1000,
        platform: options.runtime === 'browser' ? 'javascript' : 'node',
        level: context.level ?? 'error',
        environment: options.environment || 'production',
        ...(options.release ? { release: options.release } : {}),
        ...(context.transaction ? { transaction: scrubPath(context.transaction) } : {}),
        tags,
        exception: { values: exceptionChain(error) },
      });
      const body = [
        JSON.stringify({ event_id: id, sent_at: new Date(now).toISOString() }),
        JSON.stringify({ type: 'event', length: byteLength(event) }),
        event,
        '',
      ].join('\n');

      const request = platform
        .fetch(dsn.url, {
          ...options.init,
          method: 'POST',
          // A "simple" content type: no preflight from the browser.
          headers: { 'content-type': 'text/plain;charset=UTF-8' },
          body,
        })
        .then((res) => {
          if (res.status === 429) {
            const seconds = Number(res.headers.get('retry-after')) || 60;
            pausedUntil = Date.now() + seconds * 1000;
          }
        })
        // The monitor being down is not our failure to report.
        .catch(() => {});
      pending.add(request);
      void request.finally(() => pending.delete(request));
    } catch {
      // Reporting must never break what it reports on.
    }
  }

  async function flush(timeoutMs: number): Promise<void> {
    const timers = globalThis as unknown as {
      setTimeout(fn: () => void, ms: number): unknown;
    };
    await Promise.race([
      Promise.all(pending),
      new Promise<void>((resolve) => void timers.setTimeout(resolve, timeoutMs)),
    ]);
  }

  return { enabled: dsn !== null, capture, flush };
}

/** The CSP `connect-src` value: this origin, plus the error service's when reporting is on. */
export function connectSources(dsn: string | undefined): string {
  const parsed = parseDsn(dsn);
  return parsed ? `'self' ${parsed.origin}` : "'self'";
}
