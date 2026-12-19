/**
 * Order mail templates (roadmap task 26): what each kind tells the shopper, which details reach
 * the mail and which never do, and that nothing a store or shopper typed can add a header.
 */
import { randomBytes } from 'node:crypto';
import { ORDER_MAIL_KINDS, type OrderMail, type OutboxPayload } from '@storeforge/db';
import { describe, expect, it } from 'vitest';
import { renderOrderMail, renderOutboxMail } from '../../src/modules/notifications/index.js';
import { UnknownMailKindError, renderMail, secretsOf } from '../../src/platform/mail/index.js';

// Made at test time, like checkout makes the real one, so no token-shaped value is committed.
const TOKEN = randomBytes(32).toString('base64url');
const URL_ = `https://shop.test/orders/0193f0a2-0000-7000-8000-000000000001#${TOKEN}`;

const order = (over: Partial<OrderMail> = {}): OrderMail => ({
  storeName: 'Himalayan Threads',
  storeEmail: null,
  storePhone: '+977 980-0000000',
  number: 7,
  name: 'Sita Sharma',
  currency: 'NPR',
  lines: [
    { title: 'Pashmina shawl', variant: 'Red', quantity: 2, lineTotal: 500_000 },
    { title: 'Prayer flags', variant: null, quantity: 1, lineTotal: 25_050 },
  ],
  subtotal: 525_050,
  discountCode: 'DASHAIN10',
  discountAmount: 52_505,
  deliveryRateName: 'Valley',
  deliveryAmount: 10_000,
  total: 482_545,
  paymentMethod: 'cod',
  paymentStatus: 'pending',
  paymentInstructions: null,
  courier: null,
  trackingNumber: null,
  ...over,
});
const payload = (over: Partial<OrderMail> = {}, url?: string): OutboxPayload => ({
  to: 'sita@buyer.test',
  ...(url ? { url } : {}),
  order: order(over),
});

describe('order-placed', () => {
  it('lists the items and totals, how to pay and the status link', () => {
    const mail = renderOrderMail('order-placed', payload({}, URL_));
    expect(mail.to).toBe('sita@buyer.test');
    expect(mail.subject).toBe('Order #7 received | Himalayan Threads');
    expect(mail.text.split('\n')).toEqual(
      expect.arrayContaining([
        'Hi Sita Sharma,',
        '- Pashmina shawl (Red) x 2: Rs 5,000',
        '- Prayer flags x 1: Rs 250.50',
        'Subtotal: Rs 5,250.50',
        'Discount (DASHAIN10): -Rs 525.05',
        'Delivery (Valley): Rs 100',
        'Total: Rs 4,825.45',
        'Payment: cash on delivery. Pay Rs 4,825.45 to the rider when it arrives.',
        URL_,
        'Questions about your order? Contact Himalayan Threads at +977 980-0000000.',
      ]),
    );
    expect(mail.text).not.toMatch(/\n{3}/);
  });

  it("shows a bank transfer's instructions with the order number as the reference", () => {
    const mail = renderOrderMail(
      'order-placed',
      payload(
        {
          paymentMethod: 'bank_transfer',
          paymentInstructions: 'Nabil Bank\r\nAccount 0123456789',
          discountAmount: 0,
          discountCode: null,
          total: 535_050,
        },
        URL_,
      ),
    );
    expect(mail.text).toContain('Payment: bank transfer. Pay Rs 5,350.50');
    expect(mail.text).toContain('with #7 as the reference');
    expect(mail.text).toContain('Nabil Bank\nAccount 0123456789');
    expect(mail.text).not.toContain('Discount');
  });

  it('leaves the link out when the row has none', () => {
    expect(renderOrderMail('order-placed', payload()).text).not.toContain('30 days');
  });
});

describe('status mail', () => {
  it('has a subject and a first line for every kind, and no status link', () => {
    // `order-new` goes to the store, not the shopper.
    for (const kind of ORDER_MAIL_KINDS.filter((k) => k !== 'order-new')) {
      const mail = renderOrderMail(kind, payload());
      expect(mail.subject).toMatch(/#7\b.* \| Himalayan Threads$/);
      expect(mail.text.startsWith('Hi Sita Sharma,\n\n')).toBe(true);
      if (kind !== 'order-placed') expect(mail.text).not.toContain('https://');
    }
  });

  it('tells the store what was ordered and how it will be paid', () => {
    const mail = renderOrderMail('order-new', payload());
    expect(mail.subject).toBe('New order #7 | Himalayan Threads');
    expect(mail.text).toContain('Sita Sharma placed order #7.');
    expect(mail.text).toContain('Payment: cash on delivery');
  });

  it('names the courier and tracking number, and reminds a COD shopper to have the money', () => {
    const shipped = renderOrderMail(
      'order-shipped',
      payload({ courier: 'Upaya', trackingNumber: 'UP-1' }),
    );
    expect(shipped.subject).toBe('Order #7 is on its way | Himalayan Threads');
    expect(shipped.text).toContain('Courier: Upaya\nTracking number: UP-1');
    expect(shipped.text).toContain('Please have Rs 4,825.45 ready for the rider.');
    const paid = renderOrderMail('order-shipped', payload({ paymentStatus: 'paid' }));
    expect(paid.text).not.toContain('ready for the rider');
    expect(renderOrderMail('order-tracking-updated', payload()).text).toContain(
      'The courier and tracking number have been removed.',
    );
  });

  it('mentions a refund only when the cancelled order was paid', () => {
    expect(renderOrderMail('order-cancelled', payload()).text).toContain(
      'Nothing was charged for this order.',
    );
    expect(renderOrderMail('order-cancelled', payload({ paymentStatus: 'paid' })).text).toContain(
      'You paid Rs 4,825.45 for this order. Himalayan Threads will contact you about your refund.',
    );
  });

  it('confirms a payment with its amount', () => {
    expect(renderOrderMail('order-payment-confirmed', payload()).text).toContain(
      'Himalayan Threads has received your payment of Rs 4,825.45 for order #7.',
    );
  });
});

describe('what store and shopper text can do', () => {
  it('cannot break a header or add one', () => {
    const mail = renderOrderMail(
      'order-confirmed',
      payload({ storeName: 'Shop\r\nBcc: victim@example.test' }),
    );
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.subject).toBe('Order #7 confirmed | Shop Bcc: victim@example.test');
    expect(renderOrderMail('order-confirmed', { ...payload(), to: 'a@b.test\r\nX: y' }).to).toBe(
      'a@b.test X: y',
    );
  });

  it('falls back to neutral words for an empty store or shopper name', () => {
    const mail = renderOrderMail('order-delivered', payload({ storeName: ' ', name: '' }));
    expect(mail.subject).toBe('Order #7 delivered | the store');
    expect(mail.text.startsWith('Hi there,')).toBe(true);
  });

  it('refuses a row without its order', () => {
    expect(() => renderOrderMail('order-placed', { to: 'x@y.test' })).toThrow(/without its order/);
  });
});

describe('the worker renderer', () => {
  it('sends order kinds to the order templates and the rest to the platform', () => {
    expect(renderOutboxMail('order-delivered', payload()).subject).toContain('delivered');
    expect(renderOutboxMail('shopper-code', { to: 'x@y.test', code: '123456' }).text).toContain(
      '123456',
    );
    expect(() => renderMail('order-delivered', payload())).toThrow(UnknownMailKindError);
  });

  it('treats the status link token and the shopper name as secrets', () => {
    const secrets = secretsOf(payload({}, URL_));
    expect(secrets).toEqual(
      expect.arrayContaining(['sita@buyer.test', URL_, TOKEN, 'Sita Sharma']),
    );
  });
});
