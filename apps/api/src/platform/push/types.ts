import type { OutboxPayload } from '@storeforge/db';

/** One push notification to one device. `to` is an Expo push token. */
export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data: Record<string, string>;
}

/**
 * What the push service said about one message, in the order the messages were sent. `error` is
 * the service's error code (`DeviceNotRegistered`, `MessageTooBig`, ...) when it refused it.
 */
export type PushTicket = { ok: true } | { ok: false; error: string | undefined };

/** The worker's only way out to a push service. */
export interface PushClient {
  /** Resolves with one ticket per message once the service answered; rejects when it did not. */
  send(messages: PushMessage[]): Promise<PushTicket[]>;
}

/** Sends the push notification of one outbox row (the row's tenant and payload). */
export interface PushDeliverer {
  deliver(tenantId: string, payload: OutboxPayload): Promise<void>;
}

/** A refusal of the whole request. `permanent` means retrying the same request cannot help. */
export class PushError extends Error {
  override readonly name = 'PushError';
  constructor(
    message: string,
    readonly permanent = false,
  ) {
    super(message);
  }
}
