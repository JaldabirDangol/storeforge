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

/** Renders the mail of one outbox row. The worker composes the platform's and the modules'. */
export type MailRenderer = (kind: OutboxKind, payload: OutboxPayload) => MailMessage;

/**
 * Plain-text auth mail. The one-time link (staff) or sign-in code (shoppers) appears in the
 * body only. Wording follows docs/security/authentication.md (link lifetimes). Business mail
 * (order mail) is rendered by its module; this throws for any kind it does not know.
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
    case 'shopper-account-notice': {
      const store = oneLine(payload.businessName ?? '') || 'the store';
      const what = {
        phone_added: 'A phone number was added for signing in to your account.',
        phone_removed: 'The phone number for signing in to your account was removed.',
        email_added: 'This address was added to your account.',
      }[payload.change ?? 'phone_added'];
      return {
        to,
        subject: `Your account at ${store} changed`,
        text: [what, '', `If this was not you, contact ${store} now.`].join('\n'),
      };
    }
    case 'shopper-code': {
      const store = oneLine(payload.businessName ?? '') || 'the store';
      if (payload.purpose === 'link_email') {
        return {
          to,
          subject: `Your code to add this address at ${store}`,
          text: [
            `Enter this code to add this email address to your account at ${store}:`,
            '',
            payload.code ?? '',
            '',
            'The code works once and expires in 10 minutes.',
            'If you did not ask for it, do not share the code, and ignore this email.',
          ].join('\n'),
        };
      }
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
    case 'shopper-delete-code': {
      const store = oneLine(payload.businessName ?? '') || 'the store';
      return {
        to,
        subject: `Your code to delete your account at ${store}`,
        text: [
          `Enter this code to delete your account at ${store}:`,
          '',
          payload.code ?? '',
          '',
          'The code works once and expires in 10 minutes. Deleting cannot be undone.',
          'If you did not ask for it, do not share the code, and ignore this email.',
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
    default:
      throw new UnknownMailKindError(kind);
  }
}

/** No template for this kind: retrying cannot help, so the worker gives the row up. */
export class UnknownMailKindError extends Error {
  constructor(kind: string) {
    super(`no template for mail kind ${kind}`);
    this.name = 'UnknownMailKindError';
  }
}
