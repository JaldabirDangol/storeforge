import { createTransport } from 'nodemailer';
import type { SmtpConfig } from '../config/index.js';
import type { MailMessage } from './templates.js';

/** Sends rendered mail. The worker's only way out to a mail server. */
export interface MailTransport {
  /** Resolves once the server accepted the message; rejects with the server's reason. */
  send(message: MailMessage): Promise<void>;
  close(): void;
}

/**
 * True when retrying cannot help: the server refused the recipient (a 5xx reply to RCPT TO, which
 * nodemailer reports as EENVELOPE). Everything else (connection errors, timeouts, 4xx replies,
 * authentication failures that an operator can fix) is retried.
 */
export function isPermanentFailure(err: unknown): boolean {
  const { code, responseCode, command } = (err ?? {}) as {
    code?: unknown;
    responseCode?: unknown;
    command?: unknown;
  };
  const rejectedRecipient =
    typeof responseCode === 'number' &&
    responseCode >= 500 &&
    responseCode < 600 &&
    (code === 'EENVELOPE' || command === 'RCPT TO');
  return rejectedRecipient;
}

/**
 * SMTP through nodemailer: implicit TLS on port 465, STARTTLS when the server offers it, and
 * STARTTLS required when `requireTls` is set (production). Certificates are verified. Timeouts
 * are short so one stuck server cannot hold the worker past its claim's lease. File and URL
 * attachments are disabled: the worker only ever sends text it rendered itself. Nodemailer's own
 * logging is off, so no address or body reaches the logs.
 */
export function createSmtpTransport(smtp: SmtpConfig): MailTransport {
  const secure = smtp.port === 465;
  const transporter = createTransport(
    {
      host: smtp.host,
      port: smtp.port,
      secure,
      requireTLS: smtp.requireTls && !secure,
      ...(smtp.auth ? { auth: { user: smtp.auth.user, pass: smtp.auth.pass } } : {}),
      connectionTimeout: 30_000,
      greetingTimeout: 30_000,
      socketTimeout: 60_000,
      disableFileAccess: true,
      disableUrlAccess: true,
      logger: false,
      debug: false,
    },
    { from: smtp.from },
  );
  return {
    async send(message: MailMessage): Promise<void> {
      await transporter.sendMail({ to: message.to, subject: message.subject, text: message.text });
    },
    close(): void {
      transporter.close();
    },
  };
}
