/** One text message. `to` is a normalised Nepali mobile number (`+9779XXXXXXXXX`). */
export interface SmsMessage {
  to: string;
  text: string;
}

/** The worker's only way out to an SMS provider. */
export interface SmsSender {
  /** Resolves once the provider accepted the message; rejects with its reason. */
  send(message: SmsMessage): Promise<void>;
}

/** A refusal by the provider. `permanent` means retrying the same message cannot help. */
export class SmsError extends Error {
  override readonly name = 'SmsError';
  constructor(
    message: string,
    readonly permanent = false,
  ) {
    super(message);
  }
}
