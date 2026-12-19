import type { OutboxKind, OutboxPayload } from '@storeforge/db';

/** One rendered mail, ready for the transport. The sender comes from SMTP_FROM. */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

/** Line breaks and other control characters out of anything that ends up in a header. */
function oneLine(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
}

/**
 * Plain-text auth mail. The one-time link (staff) or sign-in code (shoppers) appears in the
 * body only. Wording follows docs/security/authentication.md (link lifetimes).
 */
export function renderMail(kind: OutboxKind, payload: OutboxPayload): MailMessage {
  const to = oneLine(payload.to);
  switch (kind) {
    case 'verify-email':
      return {
        to,
        subject: 'Confirm your email address',
        text: [
          'Open this link to confirm your email address for Storeforge:',
          '',
          payload.url ?? '',
          '',
          'The link works once and expires in 24 hours.',
          'If you did not create an account, ignore this email.',
        ].join('\n'),
      };
    case 'reset-password':
      return {
        to,
        subject: 'Set your password',
        text: [
          'Open this link to set a new password for your Storeforge account:',
          '',
          payload.url ?? '',
          '',
          'The link works once and expires in 1 hour. Setting a password signs out every session.',
          'If you did not ask for this, ignore this email; your password stays the same.',
        ].join('\n'),
      };
    case 'shopper-code': {
      const store = oneLine(payload.businessName ?? '') || 'the store';
      return {
        to,
        subject: `Your sign-in code for ${store}`,
        text: [
          `Enter this code to sign in to ${store}:`,
          '',
          payload.code ?? '',
          '',
          'The code works once and expires in 10 minutes.',
          'If you did not ask for it, ignore this email.',
        ].join('\n'),
      };
    }
    case 'invitation': {
      const business = oneLine(payload.businessName ?? '') || 'a business';
      return {
        to,
        subject: `You are invited to join ${business}`,
        text: [
          `You have been invited to join ${business} on Storeforge.`,
          '',
          'Open this link to accept the invitation:',
          '',
          payload.url ?? '',
          '',
          'The invitation expires in 48 hours.',
          'If you did not expect it, ignore this email.',
        ].join('\n'),
      };
    }
  }
}
