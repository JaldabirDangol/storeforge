import type { LoggerService, LogLevel } from '@nestjs/common';
import { currentRequestContext } from '../http/request-context.js';
import { redact, redactText } from './redact.js';

/** Levels in Nest's order of severity, most severe last. */
const SEVERITY: Record<LogLevel, number> = {
  verbose: 0,
  debug: 1,
  log: 2,
  warn: 3,
  error: 4,
  fatal: 5,
};

/** Nest's level names mapped to the usual names in log tooling. */
const LEVEL_NAME: Record<LogLevel, string> = {
  verbose: 'trace',
  debug: 'debug',
  log: 'info',
  warn: 'warn',
  error: 'error',
  fatal: 'fatal',
};

export interface JsonLoggerOptions {
  /** Lowest level written. Defaults to `log` (info). */
  minLevel?: LogLevel;
  /** Where each line goes. Defaults to stdout; tests pass a collector. */
  write?: (line: string) => void;
  /** Told about every `error` and `fatal` entry (error reporting). */
  report?: (entry: {
    context: string | undefined;
    message: unknown;
    detail: unknown;
    stack: string | undefined;
  }) => void;
  /** Clock for the `time` field. */
  now?: () => Date;
}

/**
 * Writes one JSON object per line: `time`, `level`, `context`, `msg`, the current request's
 * `requestId` and `tenantId`, and any fields passed as an object. Every value goes through
 * {@link redact} first, so tokens, cookies, passwords, codes, API keys and personal data are
 * replaced with `[REDACTED]` (security controls checklist, "Error handling without leaks").
 *
 * Use it through Nest's `Logger`: `logger.log('text')`, `logger.log({ msg: 'text', orderId })`,
 * `logger.error('text', err.stack)`.
 */
export class JsonLogger implements LoggerService {
  private minSeverity: number;
  private readonly enabled = new Set<LogLevel>();
  private readonly write: (line: string) => void;
  private readonly now: () => Date;
  private readonly report: JsonLoggerOptions['report'];

  constructor(options: JsonLoggerOptions = {}) {
    this.minSeverity = SEVERITY[options.minLevel ?? 'log'];
    this.write = options.write ?? ((line) => process.stdout.write(line));
    this.now = options.now ?? (() => new Date());
    this.report = options.report;
  }

  log(message: unknown, ...params: unknown[]): void {
    this.emit('log', message, params);
  }
  error(message: unknown, ...params: unknown[]): void {
    this.emit('error', message, params);
  }
  warn(message: unknown, ...params: unknown[]): void {
    this.emit('warn', message, params);
  }
  debug(message: unknown, ...params: unknown[]): void {
    this.emit('debug', message, params);
  }
  verbose(message: unknown, ...params: unknown[]): void {
    this.emit('verbose', message, params);
  }
  fatal(message: unknown, ...params: unknown[]): void {
    this.emit('fatal', message, params);
  }

  /** Called by Nest with the `logger` levels an app was created with. */
  setLogLevels(levels: LogLevel[]): void {
    this.enabled.clear();
    for (const level of levels) this.enabled.add(level);
    this.minSeverity = Number.POSITIVE_INFINITY;
  }

  private isEnabled(level: LogLevel): boolean {
    return this.enabled.has(level) || SEVERITY[level] >= this.minSeverity;
  }

  private emit(level: LogLevel, message: unknown, params: unknown[]): void {
    if (!this.isEnabled(level)) return;
    const rest = [...params];
    // Nest's Logger appends its context as the last argument.
    const context = rest.length > 0 && typeof rest.at(-1) === 'string' ? rest.pop() : undefined;
    // error(message, stack): Nest passes the stack (or undefined) first.
    let stack: unknown;
    if ((level === 'error' || level === 'fatal') && rest.length > 0) {
      const first = rest[0];
      if (first === undefined || typeof first === 'string') stack = rest.shift();
    }

    const ctx = currentRequestContext();
    const entry: Record<string, unknown> = {
      time: this.now().toISOString(),
      level: LEVEL_NAME[level],
      ...(context !== undefined ? { context } : {}),
      ...(ctx ? { requestId: ctx.requestId } : {}),
      ...(ctx?.tenantId !== undefined ? { tenantId: ctx.tenantId } : {}),
    };

    if (message instanceof Error) {
      entry.msg = message.message;
      entry.err = message;
    } else if (typeof message === 'object' && message !== null) {
      Object.assign(entry, message);
    } else {
      entry.msg = String(message);
    }
    if (typeof stack === 'string') entry.stack = stack;
    if (rest.length > 0) entry.extra = rest.length === 1 ? rest[0] : rest;

    this.write(`${safeStringify(redact(entry))}\n`);

    if (this.report && (level === 'error' || level === 'fatal')) {
      const fields = typeof message === 'object' && message !== null ? message : undefined;
      const { msg, error, err } = (fields ?? {}) as Record<string, unknown>;
      this.report({
        context: typeof context === 'string' ? context : undefined,
        message: message instanceof Error || !fields ? message : msg,
        detail: err ?? error,
        stack: typeof stack === 'string' ? stack : undefined,
      });
    }
  }
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return JSON.stringify({ level: 'error', msg: redactText('log entry could not be serialized') });
  }
}
