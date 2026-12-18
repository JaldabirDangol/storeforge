import { Logger } from '@nestjs/common';

/** Injection token for the {@link AuthMailer}. */
export const AUTH_MAILER = Symbol('AUTH_MAILER');

export type AuthMailKind = 'verify-email' | 'reset-password' | 'invitation';

export interface AuthMail {
  kind: AuthMailKind;
  to: string;
  /** The one-time link. Secret: it must never be logged outside development. */
  url: string;
  /** Business name, for invitations. */
  businessName?: string;
}

/**
 * Sends staff auth emails (verification, password reset, invitation). The outbox and the real
 * mail transport come with the notifications work (roadmap task 26); until then this port is
 * the boundary that tests replace with an in-memory outbox.
 */
export interface AuthMailer {
  send(mail: AuthMail): Promise<void>;
}

const logger = new Logger('AuthMail');

/**
 * The default until a mail transport exists. In development it prints the link so a developer
 * can follow it; in any other environment it refuses, so a missing transport fails loudly
 * instead of silently dropping invitations. It never logs the link outside development.
 */
export class UnconfiguredAuthMailer implements AuthMailer {
  constructor(private readonly nodeEnv: string) {}

  async send(mail: AuthMail): Promise<void> {
    if (this.nodeEnv === 'development') {
      logger.log(`[development only] ${mail.kind} mail for ${mail.to}: ${mail.url}`);
      return;
    }
    logger.error(`Cannot send ${mail.kind} mail: no mail transport is configured`);
    throw new Error('Mail delivery is not configured');
  }
}

/** Keeps mails in memory. For tests and the create-admin command. */
export class InMemoryAuthMailer implements AuthMailer {
  readonly sent: AuthMail[] = [];

  async send(mail: AuthMail): Promise<void> {
    this.sent.push(mail);
  }

  last(kind: AuthMailKind, to: string): AuthMail | undefined {
    return [...this.sent].reverse().find((m) => m.kind === kind && m.to === to.toLowerCase());
  }
}
