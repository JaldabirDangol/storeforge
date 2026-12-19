import { Logger } from '@nestjs/common';
import { createDb, createTenantDb, enqueueOutbox, type Db, type TenantDb } from '@storeforge/db';
import type pg from 'pg';

/** Injection token for the {@link AuthMailer}. */
export const AUTH_MAILER = Symbol('AUTH_MAILER');

export type AuthMailKind = 'verify-email' | 'reset-password' | 'invitation';

export interface AuthMail {
  kind: AuthMailKind;
  to: string;
  /** The one-time link. Secret: it must never be logged. */
  url: string;
  /** Business name, for invitations. */
  businessName?: string;
  /** The business (organization id) an invitation belongs to. Required for invitations. */
  tenantId?: string;
}

/**
 * Sends staff auth emails (verification, password reset, invitation). The api writes them to the
 * outbox ({@link OutboxAuthMailer}); the worker delivers them. Tests replace this port with an
 * in-memory one.
 */
export interface AuthMailer {
  send(mail: AuthMail): Promise<void>;
}

const logger = new Logger('AuthMail');

/**
 * Writes auth mail to `app.outbox` for the worker to deliver (apps/api/src/worker.ts).
 *
 * - Verification and password reset belong to no business (staff are global users): they are
 *   platform rows, written with no tenant set.
 * - Invitations are written inside `TenantDb.run` for the inviting business.
 *
 * Better Auth calls these hooks after its own write has committed and gives us no handle on its
 * transaction, so each mail is its own short transaction right after it. If the insert fails, the
 * request fails and the staff member can ask again (resend the verification, re-invite); a mail
 * is never reported as sent when it was not queued.
 */
export class OutboxAuthMailer implements AuthMailer {
  private readonly db: Db;
  private readonly tenantDb: TenantDb;

  /** `pool` connects as app_user. */
  constructor(pool: pg.Pool) {
    this.db = createDb(pool);
    this.tenantDb = createTenantDb(pool);
  }

  async send(mail: AuthMail): Promise<void> {
    const payload = {
      to: mail.to,
      url: mail.url,
      ...(mail.businessName !== undefined ? { businessName: mail.businessName } : {}),
    };
    let outboxId: string;
    if (mail.kind === 'invitation') {
      const tenantId = mail.tenantId;
      if (!tenantId) throw new Error('An invitation mail needs its business (tenantId)');
      outboxId = await this.tenantDb.run({ tenantId }, (tx) =>
        enqueueOutbox(tx, { kind: 'invitation', tenantId, payload }),
      );
    } else {
      outboxId = await enqueueOutbox(this.db, { kind: mail.kind, payload });
    }
    logger.log({ msg: 'mail queued', kind: mail.kind, outboxId });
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
