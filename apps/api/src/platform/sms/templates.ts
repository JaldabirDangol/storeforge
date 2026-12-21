import type { OutboxPayload, SmsKind } from '@storeforge/db';
import type { SmsMessage } from './types.js';

/**
 * Text messages are plain ASCII and one segment (160 characters) where the store's name allows:
 * a character outside it would make the message cost twice or more.
 */
function storeName(value: string | undefined): string {
  const ascii = (value ?? '')
    .replace(/[^\x20-\x7e]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim()
    .slice(0, 30)
    .trim();
  return ascii || 'the store';
}

const plain = (value: string) =>
  value
    .replace(/[^\x20-\x7e]+/g, ' ')
    .trim()
    .slice(0, 30);

function codeText(payload: OutboxPayload, store: string): string {
  const code = payload.code ?? '';
  if (payload.purpose === 'delete_account') {
    return `${code} confirms deleting your ${store} account. Do not share it.`;
  }
  if (payload.purpose === 'link_phone') {
    return `${code} adds this number to a ${store} account. If you did not ask, do not share it.`;
  }
  return `${code} is your ${store} sign-in code, valid 10 minutes. Do not share it.`;
}

function orderText(payload: OutboxPayload, store: string): string {
  const info = payload.orderSms!;
  const order = `${store}: order #${info.number}`;
  if (info.event === 'shipped') {
    const by = info.courier ? ` by ${plain(info.courier)}` : '';
    const tracking = info.trackingNumber ? ` Tracking: ${plain(info.trackingNumber)}.` : '';
    return `${order} has been shipped${by}.${tracking}`;
  }
  return `${order} ${info.event === 'confirmed' ? 'is confirmed' : `has been ${info.event}`}.`;
}

/** Renders one outbox row of an SMS kind. */
export function renderSms(kind: SmsKind, payload: OutboxPayload): SmsMessage {
  const store = storeName(payload.businessName ?? payload.order?.storeName);
  const to = payload.to;
  switch (kind) {
    case 'sms-code':
      return { to, text: codeText(payload, store) };
    case 'sms-order':
      return { to, text: orderText(payload, store) };
    case 'sms-notice':
      return {
        to,
        text:
          payload.change === 'email_added'
            ? `${store}: an email address was added to your account. Not you? Contact the store.`
            : `${store}: this number was removed from your account. Not you? Contact the store.`,
      };
  }
}
