import { Logger, type LoggerService } from '@nestjs/common';
import {
  claimOutbox,
  isPushKind,
  isSmsKind,
  markOutboxFailed,
  markOutboxSent,
  releaseOutboxClaim,
  type ClaimedOutboxMessage,
  type Db,
  type OutboxPayload,
} from '@storeforge/db';
import { PushError, type PushDeliverer } from '../push/index.js';
import { renderSms, SmsError, type SmsSender } from '../sms/index.js';
import { DEFAULT_RETRY_POLICY, describeFailure, nextAttemptAt, type RetryPolicy } from './retry.js';
import { isPermanentFailure, type MailTransport } from './smtp-transport.js';
import { renderMail, type MailRenderer } from './templates.js';

export interface OutboxWorkerOptions {
  /** Rows claimed per round. Small, so a stopping worker has little to hand back. */
  batchSize?: number;
  /** Pause after a round that found nothing due. */
  pollIntervalMs?: number;
  /** How long a claim holds a row; longer than the transport's timeouts together. */
  leaseMs?: number;
  retry?: RetryPolicy;
  /** Renders each row; defaults to the platform's auth mail. worker.ts adds the order mail. */
  render?: MailRenderer;
  /** Sends the SMS kinds; without it text messages are given up (SMS is off). */
  sms?: SmsSender | undefined;
  /** Sends the push kinds; without it push notifications are given up (push is off). */
  push?: PushDeliverer | undefined;
  now?: () => Date;
  random?: () => number;
  logger?: Pick<LoggerService, 'log' | 'warn' | 'error'>;
}

/**
 * A text costs money and may have been accepted although the answer got lost, so it is tried
 * fewer times than a mail (about 4 minutes in all, well within a code's 10).
 */
const SMS_MAX_ATTEMPTS = 4;

/** The parts of a payload that must never reach a log line or `last_error`. */
export function secretsOf(payload: OutboxPayload): string[] {
  const secrets = [payload.to];
  // Providers name a number without its country code.
  if (payload.to.startsWith('+977')) secrets.push(payload.to.slice(4));
  if (payload.code) secrets.push(payload.code);
  if (payload.order?.name) secrets.push(payload.order.name);
  if (!payload.url) return secrets;
  secrets.push(payload.url);
  try {
    const url = new URL(payload.url);
    // The order status link carries its token after `#`.
    if (url.hash.length > 1) secrets.push(decodeURIComponent(url.hash.slice(1)));
    for (const value of url.searchParams.values()) secrets.push(value);
    for (const segment of url.pathname.split('/')) {
      if (segment.length >= 16) secrets.push(decodeURIComponent(segment));
    }
  } catch {
    // Not a URL: the whole value above is enough.
  }
  return secrets;
}

/**
 * Delivers the outbox (docs/architecture/modules.md, platform `mail`). Each round claims due rows
 * with FOR UPDATE SKIP LOCKED (any number of workers can run side by side), renders and sends each
 * one, then marks it sent, schedules a retry with exponential backoff, or gives up after the last
 * attempt or a permanent refusal. Log lines name the row id, kind, tenant and attempt only: never
 * the address, the link or the body.
 *
 * `db` must connect as app_worker. Mail rows carry everything needed to send them, so delivery
 * reads no tenant table; a later job kind that does must run in `TenantDb.run` with the row's
 * tenant.
 */
export class OutboxWorker {
  private readonly batchSize: number;
  private readonly pollIntervalMs: number;
  private readonly leaseMs: number;
  private readonly retry: RetryPolicy;
  private readonly render: MailRenderer;
  private readonly sms: SmsSender | undefined;
  private readonly push: PushDeliverer | undefined;
  private readonly now: () => Date;
  private readonly random: () => number;
  private readonly logger: Pick<LoggerService, 'log' | 'warn' | 'error'>;
  private stopping = false;
  private wake: (() => void) | undefined;
  private loop: Promise<void> | undefined;

  constructor(
    private readonly db: Db,
    private readonly transport: MailTransport,
    options: OutboxWorkerOptions = {},
  ) {
    this.batchSize = options.batchSize ?? 5;
    this.pollIntervalMs = options.pollIntervalMs ?? 5_000;
    this.leaseMs = options.leaseMs ?? 5 * 60_000;
    this.retry = options.retry ?? DEFAULT_RETRY_POLICY;
    this.render = options.render ?? renderMail;
    this.sms = options.sms;
    this.push = options.push;
    this.now = options.now ?? (() => new Date());
    this.random = options.random ?? Math.random;
    this.logger = options.logger ?? new Logger('Outbox');
  }

  /** One round: claim, deliver each row in turn. Returns how many rows were claimed. */
  async runOnce(): Promise<number> {
    const claimed = await claimOutbox(this.db, {
      now: this.now(),
      limit: this.batchSize,
      leaseMs: this.leaseMs,
    });
    for (const [index, message] of claimed.entries()) {
      if (this.stopping) {
        await this.handBack(claimed.slice(index));
        break;
      }
      await this.deliver(message);
    }
    return claimed.length;
  }

  /** Runs rounds until {@link stop}; a round that fails (database down) is logged and retried. */
  start(): void {
    this.loop ??= this.run();
  }

  /** Finishes the mail being sent, hands the rest of the batch back, and resolves when idle. */
  async stop(): Promise<void> {
    this.stopping = true;
    this.wake?.();
    await this.loop;
  }

  private async run(): Promise<void> {
    while (!this.stopping) {
      let claimed = 0;
      try {
        claimed = await this.runOnce();
      } catch (err) {
        this.logger.error({ msg: 'outbox round failed', error: describeFailure(err, []) });
      }
      if (claimed === 0 && !this.stopping) await this.sleep(this.pollIntervalMs);
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(done, ms);
      function done(): void {
        clearTimeout(timer);
        resolve();
      }
      this.wake = done;
    });
  }

  private async deliver(message: ClaimedOutboxMessage): Promise<void> {
    const fields = {
      outboxId: message.id,
      kind: message.kind,
      attempt: message.attempts,
      ...(message.tenantId ? { tenantId: message.tenantId } : {}),
    };
    // A row claimed again after its lease ran out on the last attempt: give up without sending.
    const retry = isSmsKind(message.kind)
      ? { ...this.retry, maxAttempts: Math.min(this.retry.maxAttempts, SMS_MAX_ATTEMPTS) }
      : this.retry;
    if (message.attempts > retry.maxAttempts) {
      const error = 'gave up: the last attempt did not finish before its lease ran out';
      await markOutboxFailed(this.db, { ...message, error, retryAt: null });
      this.logger.error({ msg: 'mail given up', ...fields, error });
      return;
    }

    // A row that cannot be rendered (no template, missing fields) never will be: give it up.
    let send: () => Promise<void>;
    try {
      send = this.prepare(message);
    } catch (err) {
      const error = describeFailure(err, secretsOf(message.payload));
      await markOutboxFailed(this.db, { ...message, error, retryAt: null });
      this.logger.error({ msg: 'mail could not be rendered; given up', ...fields, error });
      return;
    }

    try {
      await send();
    } catch (err) {
      const error = describeFailure(err, secretsOf(message.payload));
      const permanent =
        ((err instanceof SmsError || err instanceof PushError) && err.permanent) ||
        isPermanentFailure(err);
      const retryAt = nextAttemptAt(message.attempts, permanent, this.now(), retry, this.random);
      const current = await markOutboxFailed(this.db, { ...message, error, retryAt });
      if (!current) {
        this.logger.warn({ msg: 'mail claim expired before the failure was recorded', ...fields });
      } else if (retryAt) {
        this.logger.warn({ msg: 'mail delivery failed, will retry', ...fields, error, retryAt });
      } else {
        this.logger.error({ msg: 'mail given up', ...fields, permanent, error });
      }
      return;
    }

    const current = await markOutboxSent(this.db, { ...message, now: this.now() });
    if (current) {
      this.logger.log({ msg: 'mail sent', ...fields });
    } else {
      this.logger.warn({
        msg: 'mail sent after its claim expired; it may be sent twice',
        ...fields,
      });
    }
  }

  /** Renders the row and returns what sends it; throws when it never can be sent. */
  private prepare({ kind, payload, tenantId }: ClaimedOutboxMessage): () => Promise<void> {
    if (isPushKind(kind)) {
      const push = this.push;
      if (!push) throw new Error('push notifications are not configured (PUSH_DRIVER)');
      if (!tenantId) throw new Error('a push notification needs its tenant');
      return () => push.deliver(tenantId, payload);
    }
    if (!isSmsKind(kind)) {
      const mail = this.render(kind, payload);
      return () => this.transport.send(mail);
    }
    const sms = this.sms;
    if (!sms) throw new Error('SMS is not configured (SMS_DRIVER)');
    // A code that no longer works is not worth paying for.
    if (payload.expiresAt && Date.parse(payload.expiresAt) <= this.now().getTime()) {
      throw new Error('the code expired before it could be sent');
    }
    const message = renderSms(kind, payload);
    return () => sms.send(message);
  }

  private async handBack(messages: ClaimedOutboxMessage[]): Promise<void> {
    for (const message of messages) await releaseOutboxClaim(this.db, message);
  }
}
