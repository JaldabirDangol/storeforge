import {
  enqueueOutbox,
  tenantSettings,
  type OutboxPayload,
  type SupportMail,
  type TenantTx,
} from '@storeforge/db';
import type { MailMessage } from '../../platform/mail/index.js';

const oneLine = (value: string) =>
  // eslint-disable-next-line no-control-regex
  value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

/** The store's name and contact address, for support mail. */
export async function supportStore(tx: TenantTx) {
  const [row] = await tx
    .select({ name: tenantSettings.storeName, email: tenantSettings.contactEmail })
    .from(tenantSettings);
  return { name: row?.name ?? '', email: row?.email ?? null };
}

/** Writes one support mail to the outbox, in the transaction of what it is about. */
export async function queueSupportMail(
  tx: TenantTx,
  tenantId: string,
  kind: 'support-shopper' | 'support-staff',
  input: { to: string; url?: string; support: SupportMail },
): Promise<void> {
  await enqueueOutbox(tx, {
    kind,
    tenantId,
    payload: {
      to: input.to,
      support: input.support,
      ...(input.url ? { url: input.url } : {}),
    },
  });
}

export function renderSupportMail(
  kind: 'support-shopper' | 'support-staff',
  payload: OutboxPayload,
): MailMessage {
  const mail = payload.support;
  if (!mail) throw new Error(`${kind} mail without its ticket`);
  const store = oneLine(mail.storeName) || 'the store';
  const ref = `#${mail.number}`;
  const to = oneLine(payload.to);
  if (kind === 'support-staff') {
    const what = {
      new: 'New support ticket',
      shopper_reply: 'New reply on support ticket',
      assigned: 'Support ticket assigned to you:',
    }[mail.step as 'new' | 'shopper_reply' | 'assigned'];
    return {
      to,
      subject: `${what} ${ref} | ${store}`,
      text: [
        oneLine(mail.subject ?? ''),
        ...(mail.message ? ['', mail.message] : []),
        '',
        'Open Support in your dashboard to answer.',
      ].join('\n'),
    };
  }
  if (mail.step === 'verify') {
    return {
      to,
      subject: `Your chat code ${mail.message ?? ''} | ${store}`.replace('  ', ' '),
      text: [
        `Your code to confirm your email address for the chat with ${store}:`,
        '',
        mail.message ?? '',
        '',
        'It works for 15 minutes. If you did not start a chat, ignore this email.',
      ].join('\n'),
    };
  }
  const [subject, first] = {
    received: ['We have your message', `${store} has received your message.`],
    replied: ['New reply', `${store} has replied to you:`],
    resolved: [
      'Ticket resolved',
      `${store} has marked your ticket as resolved. Reply if you still need help.`,
    ],
  }[mail.step as 'received' | 'replied' | 'resolved'];
  return {
    to,
    subject: `${subject} (ticket ${ref}) | ${store}`,
    text: [
      first,
      ...(mail.message ? ['', mail.message] : []),
      '',
      'Read and reply here:',
      payload.url ?? '',
      '',
      'Anyone with this link can read the conversation, so do not forward it.',
      'If you did not write to us, ignore this email.',
    ].join('\n'),
  };
}
