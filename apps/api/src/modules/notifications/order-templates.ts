import type { OrderMail, OrderMailKind, OutboxPayload } from '@storeforge/db';
import { formatMoney } from '@storeforge/ui/money';
import type { MailMessage } from '../../platform/mail/index.js';

/** Line breaks and other control characters out of anything that ends up on one line. */
function oneLine(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
}

/** Control characters out of multi-line text, keeping its line breaks. */
function lines(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => oneLine(l))
    .join('\n')
    .trim();
}

/**
 * Plain-text order mail to the shopper (roadmap task 26), rendered by the worker from the order
 * as it stood when the event happened. The templates are fixed in the MVP; the store's name and
 * contact details are the only store-specific text. A staff cancel reason and staff notes are
 * never included: they are written for staff.
 */
export function renderOrderMail(kind: OrderMailKind, payload: OutboxPayload): MailMessage {
  const order = payload.order;
  if (!order) throw new Error(`${kind} mail without its order`);
  const to = oneLine(payload.to);
  const store = oneLine(order.storeName) || 'the store';
  const ref = `#${order.number}`;
  const money = (amount: number) => formatMoney({ amount, currency: order.currency });
  const greeting = `Hi ${oneLine(order.name) || 'there'},`;
  const seeOrder = 'Open the link in your order confirmation email to see the order.';

  const mail = (subject: string, body: (string | null)[]): MailMessage => ({
    to,
    subject: `${subject} | ${store}`,
    text: [greeting, '', ...body.filter((l): l is string => l !== null), ...contact(order, store)]
      .join('\n')
      .replace(/\n{3,}/g, '\n\n'),
  });

  switch (kind) {
    case 'order-new':
      return {
        to,
        subject: `New order ${ref} | ${store}`,
        text: [
          `${oneLine(order.name) || 'A shopper'} placed order ${ref}.`,
          '',
          ...summary(order, money),
          '',
          `Payment: ${paymentName(order)}`,
          '',
          'Open Orders in your dashboard to confirm it.',
        ].join('\n'),
      };
    case 'order-placed':
      return mail(`Order ${ref} received`, [
        `Thank you for your order. ${store} has received order ${ref}.`,
        '',
        ...summary(order, money),
        '',
        ...paymentLines(order, money, ref),
        '',
        ...(payload.url
          ? ['See the status of your order at any time (the link works for 30 days):', payload.url]
          : []),
      ]);
    case 'order-confirmed':
      return mail(`Order ${ref} confirmed`, [
        `${store} has confirmed your order ${ref} and is getting it ready.`,
        `Total: ${money(order.total)}`,
        '',
        seeOrder,
      ]);
    case 'order-shipped':
      return mail(`Order ${ref} is on its way`, [
        `Your order ${ref} has left ${store} and is out for delivery.`,
        ...shipmentLines(order),
        codReminder(order, money),
        '',
        seeOrder,
      ]);
    case 'order-tracking-updated':
      return mail(`New delivery details for order ${ref}`, [
        `${store} has changed the delivery details of your order ${ref}.`,
        ...(shipmentLines(order).length > 0
          ? shipmentLines(order)
          : ['The courier and tracking number have been removed.']),
        '',
        seeOrder,
      ]);
    case 'order-delivered':
      return mail(`Order ${ref} delivered`, [
        `Your order ${ref} from ${store} has been delivered. We hope you enjoy it.`,
        '',
        seeOrder,
      ]);
    case 'order-cancelled':
      return mail(`Order ${ref} cancelled`, [
        order.cancelledByShopper
          ? `You cancelled your order ${ref} at ${store}.`
          : `${store} has cancelled your order ${ref}.`,
        order.paymentStatus === 'paid'
          ? `You paid ${money(order.total)} for this order. ${store} will contact you about your refund.`
          : 'Nothing was charged for this order.',
      ]);
    case 'order-payment-confirmed':
      return mail(`Payment received for order ${ref}`, [
        `${store} has received your payment of ${money(order.total)} for order ${ref}.`,
        '',
        seeOrder,
      ]);
  }
}

function summary(order: OrderMail, money: (amount: number) => string): string[] {
  const out = order.lines.map((l) => {
    const variant = l.variant ? ` (${oneLine(l.variant)})` : '';
    return `- ${oneLine(l.title)}${variant} x ${l.quantity}: ${money(l.lineTotal)}`;
  });
  out.push('', `Subtotal: ${money(order.subtotal)}`);
  const offers = order.offers ?? [];
  if (offers.length === 0 && order.discountAmount > 0) {
    const code = order.discountCode ? ` (${oneLine(order.discountCode)})` : '';
    out.push(`Discount${code}: -${money(order.discountAmount)}`);
  }
  for (const offer of offers) {
    if (offer.kind === 'free_shipping') out.push(`Free delivery: ${oneLine(offer.name)}`);
    else if (offer.kind === 'code') {
      out.push(`Discount (${oneLine(offer.name)}): -${money(offer.amount)}`);
    } else out.push(`${oneLine(offer.name)}: -${money(offer.amount)}`);
  }
  out.push(
    `Delivery (${oneLine(order.deliveryRateName)}): ${money(order.deliveryAmount)}`,
    `Total: ${money(order.total)}`,
  );
  return out;
}

function paymentLines(order: OrderMail, money: (amount: number) => string, ref: string): string[] {
  if (order.paymentMethod === 'bank_transfer') {
    return [
      `Payment: bank transfer. Pay ${money(order.total)} as the store explains below, with ${ref} as the reference. The store confirms the order once the money arrives.`,
      ...(order.paymentInstructions ? ['', lines(order.paymentInstructions)] : []),
    ];
  }
  if (order.paymentMethod !== 'cod') {
    return [
      `Payment: ${PROVIDERS[order.paymentMethod]}. The order is kept for a limited time until ${money(order.total)} is paid; you can pay or try again from the link below.`,
    ];
  }
  return [`Payment: cash on delivery. Pay ${money(order.total)} to the rider when it arrives.`];
}

const PROVIDERS = { khalti: 'Khalti', esewa: 'eSewa' } as const;

/** For the store's own mail. An online order is only mailed once it is paid. */
function paymentName({ paymentMethod, paymentStatus }: OrderMail): string {
  if (paymentMethod === 'cod') return 'cash on delivery';
  const name = paymentMethod === 'bank_transfer' ? 'bank transfer' : PROVIDERS[paymentMethod];
  return `${name} (${paymentStatus === 'paid' ? 'received' : 'not received yet'})`;
}

function shipmentLines(order: OrderMail): string[] {
  const out: string[] = [];
  if (order.courier) out.push(`Courier: ${oneLine(order.courier)}`);
  if (order.trackingNumber) out.push(`Tracking number: ${oneLine(order.trackingNumber)}`);
  return out;
}

function codReminder(order: OrderMail, money: (amount: number) => string): string | null {
  return order.paymentMethod === 'cod' && order.paymentStatus === 'pending'
    ? `Please have ${money(order.total)} ready for the rider.`
    : null;
}

function contact(order: OrderMail, store: string): string[] {
  const ways = [order.storeEmail, order.storePhone]
    .filter((v): v is string => Boolean(v))
    .map(oneLine);
  return ways.length > 0
    ? ['', `Questions about your order? Contact ${store} at ${ways.join(' or ')}.`]
    : [];
}
