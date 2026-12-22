import { z } from 'zod';
import { Price } from './catalog.js';
import { AppliedOffer } from './promotions.js';
import { FulfillmentStatus, OrderFulfillment, PaymentMethod } from './checkout.js';
import { PageQuery, pageOf } from './pagination.js';
import { ReturnStatus } from './returns.js';

/**
 * Order management (roadmap task 23). Actions are `POST` sub-resources; an action the order's
 * state does not allow is 409 `INVALID_ORDER_STATE`.
 */

const OrderStatus = z.enum(['pending', 'confirmed', 'fulfilled', 'cancelled']);
const PaymentStatus = z.enum(['pending', 'paid']);

/** Trimmed, single-line text. */
const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\p{Cc}]*$/u, 'No control characters');

export const AdminOrderListQuery = PageQuery.extend({
  /** An order number, or part of the customer's name, email or phone. */
  q: z.string().trim().min(1).max(100).optional(),
  status: OrderStatus.optional(),
  /** `to_ship` is every order not yet shipped and not cancelled. */
  fulfillment: z.enum(['to_ship', 'out_for_delivery', 'delivered']).optional(),
  paymentMethod: PaymentMethod.optional(),
  paymentStatus: PaymentStatus.optional(),
  /** Placed on or after this day, in the store's time zone. */
  from: z.iso.date().optional(),
  /** Placed on or before this day. */
  to: z.iso.date().optional(),
});
export type AdminOrderListQuery = z.infer<typeof AdminOrderListQuery>;

export const AdminOrderSummary = z
  .object({
    id: z.uuid(),
    number: z.number().int(),
    createdAt: z.iso.datetime(),
    name: z.string(),
    phone: z.string(),
    status: OrderStatus,
    fulfillmentStatus: FulfillmentStatus.nullable(),
    paymentMethod: PaymentMethod,
    paymentStatus: PaymentStatus,
    total: Price,
  })
  .meta({ id: 'AdminOrderSummary' });
export type AdminOrderSummary = z.infer<typeof AdminOrderSummary>;
export const AdminOrderPage = pageOf(AdminOrderSummary).meta({ id: 'AdminOrderPage' });
export type AdminOrderPage = z.infer<typeof AdminOrderPage>;

export const OrderEventType = z.enum([
  'placed',
  'confirmed',
  'shipped',
  'tracking_updated',
  'delivered',
  'cancelled',
  'payment_confirmed',
  'note',
  'refunded',
]);
export type OrderEventType = z.infer<typeof OrderEventType>;

export const AdminOrder = z
  .object({
    id: z.uuid(),
    number: z.number().int(),
    createdAt: z.iso.datetime(),
    status: OrderStatus,
    customerId: z.uuid().nullable(),
    email: z.string(),
    name: z.string(),
    phone: z.string(),
    province: z.string(),
    district: z.string(),
    municipality: z.string(),
    street: z.string(),
    landmark: z.string().nullable(),
    lines: z.array(
      z.object({
        id: z.uuid(),
        productTitle: z.string(),
        variantLabel: z.string().nullable(),
        sku: z.string().nullable(),
        unitPrice: Price,
        quantity: z.number().int(),
        lineTotal: Price,
        /** False for a product the store does not take back. */
        returnable: z.boolean(),
      }),
    ),
    subtotal: Price,
    /** The code's part of the discount. */
    discount: z.object({ code: z.string(), amount: Price }).nullable(),
    /** Every offer and code used. `free_shipping` entries are delivery waived, not part of the total. */
    discounts: z.array(AppliedOffer),
    delivery: z.object({ zoneName: z.string(), rateName: z.string(), price: Price }),
    total: Price,
    payment: z.object({
      method: PaymentMethod,
      status: PaymentStatus,
      reference: z.string().nullable(),
      confirmedAt: z.iso.datetime().nullable(),
      instructions: z.string().nullable(),
    }),
    fulfillment: OrderFulfillment.nullable(),
    /** Money owed back: set when a paid order was cancelled. */
    refund: z
      .object({
        amount: Price,
        createdAt: z.iso.datetime(),
        /** When staff recorded that the money was sent back; null while it is still owed. */
        paidAt: z.iso.datetime().nullable(),
        reference: z.string().nullable(),
      })
      .nullable(),
    /** Return requests for this order, oldest first. */
    returns: z.array(z.object({ id: z.uuid(), status: ReturnStatus, createdAt: z.iso.datetime() })),
    /** Oldest first. */
    events: z.array(
      z.object({ type: OrderEventType, note: z.string().nullable(), createdAt: z.iso.datetime() }),
    ),
  })
  .meta({ id: 'AdminOrder' });
export type AdminOrder = z.infer<typeof AdminOrder>;

/** Courier and tracking number; `null` or absent leaves the field empty. */
export const ShipmentDetails = z
  .object({
    courier: text(80).nullable().optional(),
    trackingNumber: text(100).nullable().optional(),
  })
  .meta({ id: 'ShipmentDetails' });
export type ShipmentDetails = z.infer<typeof ShipmentDetails>;

export const CancelOrderRequest = z
  .object({ reason: text(500).optional() })
  .meta({ id: 'CancelOrderRequest' });
export type CancelOrderRequest = z.infer<typeof CancelOrderRequest>;

export const ConfirmPaymentRequest = z
  .object({
    /** Required for a bank transfer (422 without). */
    reference: text(100).optional(),
  })
  .meta({ id: 'ConfirmPaymentRequest' });
export type ConfirmPaymentRequest = z.infer<typeof ConfirmPaymentRequest>;

export const OrderNoteRequest = z.object({ note: text(500) }).meta({ id: 'OrderNoteRequest' });
export type OrderNoteRequest = z.infer<typeof OrderNoteRequest>;

/**
 * A printable invoice for one order (roadmap task 24): the store's details and the order exactly
 * as it was placed. Prices, titles and the delivery address are the order's own snapshot, so a
 * product renamed or repriced later does not change an invoice. Staff notes and history stay out.
 */
export const OrderInvoice = z
  .object({
    store: z.object({
      name: z.string(),
      email: z.string().nullable(),
      phone: z.string().nullable(),
      /** An https URL, or the dashboard path of the uploaded logo; null without a logo. */
      logoUrl: z.string().nullable(),
    }),
    /** The store's IANA time zone: dates on the invoice are shown in it. */
    timezone: z.string(),
    number: z.number().int(),
    placedAt: z.iso.datetime(),
    status: OrderStatus,
    customer: z.object({
      name: z.string(),
      email: z.string(),
      phone: z.string(),
      province: z.string(),
      district: z.string(),
      municipality: z.string(),
      street: z.string(),
      landmark: z.string().nullable(),
    }),
    lines: z.array(
      z.object({
        productTitle: z.string(),
        variantLabel: z.string().nullable(),
        sku: z.string().nullable(),
        unitPrice: Price,
        quantity: z.number().int(),
        lineTotal: Price,
      }),
    ),
    subtotal: Price,
    /** The code's part of the discount. */
    discount: z.object({ code: z.string(), amount: Price }).nullable(),
    /** Every offer and code used. `free_shipping` entries are delivery waived, not part of the total. */
    discounts: z.array(AppliedOffer),
    delivery: z.object({ zoneName: z.string(), rateName: z.string(), price: Price }),
    total: Price,
    payment: z.object({
      method: PaymentMethod,
      status: PaymentStatus,
      reference: z.string().nullable(),
      confirmedAt: z.iso.datetime().nullable(),
    }),
    /** Set when a paid order was cancelled; `paidAt` once the money was sent back. */
    refund: z.object({ amount: Price, paidAt: z.iso.datetime().nullable() }).nullable(),
  })
  .meta({ id: 'OrderInvoice' });
export type OrderInvoice = z.infer<typeof OrderInvoice>;

export const RefundPaidRequest = z
  .object({
    /** A transfer or voucher number, if there is one. */
    reference: text(100).optional(),
  })
  .meta({ id: 'RefundPaidRequest' });
export type RefundPaidRequest = z.infer<typeof RefundPaidRequest>;

export const BlockedContactKind = z.enum(['phone', 'email']);

/** A phone number or email address checkout refuses. */
export const BlockedContact = z
  .object({
    id: z.uuid(),
    kind: BlockedContactKind,
    value: z.string(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'BlockedContact' });
export type BlockedContact = z.infer<typeof BlockedContact>;
export const BlockedContactList = z
  .object({ data: z.array(BlockedContact) })
  .meta({ id: 'BlockedContactList' });
export type BlockedContactList = z.infer<typeof BlockedContactList>;

export const BlockContactRequest = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('phone'),
      value: z
        .string()
        .trim()
        .regex(/^\+?[0-9][0-9 -]{5,18}[0-9]$/, 'Enter a phone number'),
    }),
    z.object({ kind: z.literal('email'), value: z.email().max(254) }),
  ])
  .meta({ id: 'BlockContactRequest' });
export type BlockContactRequest = z.infer<typeof BlockContactRequest>;
