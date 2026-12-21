import {
  enqueueOutbox,
  order,
  orderLine,
  returnItem,
  tenantSettings,
  type ReturnMail,
  type ReturnMailStep,
  type TenantTx,
} from '@storeforge/db';
import { formatMoney } from '@storeforge/ui/money';
import { asc, eq } from 'drizzle-orm';
import type { MailMessage } from '../../platform/mail/index.js';
import { ERASED_EMAIL } from './order-mail.js';

/**
 * Queues the shopper's mail about one step of a return, in the transaction that takes the step;
 * a new request also tells the store. Like order mail, the row carries all the worker needs.
 */
export async function queueReturnMail(
  tx: TenantTx,
  tenantId: string,
  input: {
    orderId: string;
    returnId: string;
    step: ReturnMailStep;
    note?: string | null;
    refundAmount?: number | null;
  },
): Promise<void> {
  const [row] = await tx.select().from(order).where(eq(order.id, input.orderId));
  if (!row) throw new Error(`order ${input.orderId} not found while queueing return mail`);
  const items = await tx
    .select({
      title: orderLine.productTitle,
      variant: orderLine.variantLabel,
      quantity: returnItem.quantity,
    })
    .from(returnItem)
    .innerJoin(orderLine, eq(orderLine.id, returnItem.orderLineId))
    .where(eq(returnItem.returnId, input.returnId))
    .orderBy(asc(orderLine.position));
  const [settings] = await tx
    .select({
      storeName: tenantSettings.storeName,
      contactEmail: tenantSettings.contactEmail,
      contactPhone: tenantSettings.contactPhone,
    })
    .from(tenantSettings);
  const returned: ReturnMail = {
    storeName: settings?.storeName ?? '',
    storeEmail: settings?.contactEmail ?? null,
    storePhone: settings?.contactPhone ?? null,
    orderNumber: row.number,
    name: row.name,
    currency: row.currency,
    step: input.step,
    items,
    note: input.note ?? null,
    refundAmount: input.refundAmount ?? null,
  };
  if (row.email !== ERASED_EMAIL) {
    await enqueueOutbox(tx, {
      kind: 'return-update',
      tenantId,
      payload: { to: row.email, returned },
    });
  }
  if (input.step === 'requested' && returned.storeEmail) {
    await enqueueOutbox(tx, {
      kind: 'return-new',
      tenantId,
      payload: { to: returned.storeEmail, returned },
    });
  }
}

const oneLine = (value: string) =>
  // eslint-disable-next-line no-control-regex
  value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

export function renderReturnMail(
  kind: 'return-update' | 'return-new',
  to: string,
  mail: ReturnMail,
): MailMessage {
  const store = oneLine(mail.storeName) || 'the store';
  const ref = `#${mail.orderNumber}`;
  const items = mail.items.map((i) => {
    const variant = i.variant ? ` (${oneLine(i.variant)})` : '';
    return `- ${oneLine(i.title)}${variant} x ${i.quantity}`;
  });
  if (kind === 'return-new') {
    return {
      to: oneLine(to),
      subject: `Return requested for order ${ref} | ${store}`,
      text: [
        `${oneLine(mail.name) || 'A shopper'} asked to return items of order ${ref}.`,
        '',
        ...items,
        '',
        'Open Returns in your dashboard to answer.',
      ].join('\n'),
    };
  }
  const amount =
    mail.refundAmount === null
      ? null
      : formatMoney({ amount: mail.refundAmount, currency: mail.currency });
  const [subject, first] = {
    requested: ['Return request received', `${store} has received your return request.`],
    approved: [
      'Return approved',
      `${store} has approved your return. Send the items back as the store explains.`,
    ],
    rejected: ['Return declined', `${store} has declined your return request.`],
    cancelled: ['Return cancelled', 'Your return request has been cancelled.'],
    received: ['Returned items received', `${store} has received the items you sent back.`],
    completed: [
      'Return finished',
      amount
        ? `${store} has finished your return and will send you a refund of ${amount}.`
        : `${store} has finished your return. No refund is due.`,
    ],
    refund_sent: ['Refund sent', `${store} has sent your refund of ${amount ?? ''}.`],
  }[mail.step] as [string, string];
  const contact = [mail.storeEmail, mail.storePhone]
    .filter((v): v is string => Boolean(v))
    .map(oneLine);
  return {
    to: oneLine(to),
    subject: `${subject} for order ${ref} | ${store}`,
    text: [
      `Hi ${oneLine(mail.name) || 'there'},`,
      '',
      first,
      ...(mail.note ? ['', `Message from the store: ${oneLine(mail.note)}`] : []),
      '',
      ...items,
      '',
      'Open the link in your order confirmation email to follow the return.',
      ...(contact.length > 0
        ? ['', `Questions? Contact ${store} at ${contact.join(' or ')}.`]
        : []),
    ].join('\n'),
  };
}
