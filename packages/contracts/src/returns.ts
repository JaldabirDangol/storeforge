import { z } from 'zod';
import { Price } from './catalog.js';
import { PaymentMethod } from './checkout.js';
import { PageQuery, pageOf } from './pagination.js';

/** Returns of delivered items: what shoppers ask for and what staff do about it. */

export const MAX_RETURN_PHOTOS = 5;
export const MAX_RETURN_WINDOW_DAYS = 365;

export const ReturnStatus = z.enum([
  'requested',
  'approved',
  'rejected',
  'cancelled',
  'received',
  'completed',
]);
export type ReturnStatus = z.infer<typeof ReturnStatus>;

export const ReturnReason = z.enum([
  'damaged',
  'wrong_item',
  'not_as_described',
  'changed_mind',
  'other',
]);
export type ReturnReason = z.infer<typeof ReturnReason>;

export const ReturnDisposition = z.enum(['restock', 'write_off']);
export type ReturnDisposition = z.infer<typeof ReturnDisposition>;

export const ReturnPolicy = z
  .object({
    enabled: z.boolean(),
    /** Days after delivery in which a return can be asked for. */
    windowDays: z.number().int().min(1).max(MAX_RETURN_WINDOW_DAYS),
  })
  .meta({ id: 'ReturnPolicy' });
export type ReturnPolicy = z.infer<typeof ReturnPolicy>;

export const ProductReturnEligibility = z
  .object({ returnable: z.boolean() })
  .meta({ id: 'ProductReturnEligibility' });
export type ProductReturnEligibility = z.infer<typeof ProductReturnEligibility>;

const ReturnRefund = z.object({
  amount: Price,
  /** When the money was sent back; null while it is still owed. */
  paidAt: z.iso.datetime().nullable(),
});

export const StoreReturn = z
  .object({
    id: z.uuid(),
    status: ReturnStatus,
    reason: ReturnReason,
    details: z.string().nullable(),
    /** What the store wrote to the shopper. */
    decisionNote: z.string().nullable(),
    createdAt: z.iso.datetime(),
    items: z.array(
      z.object({
        productTitle: z.string(),
        variantLabel: z.string().nullable(),
        quantity: z.number().int(),
      }),
    ),
    photoCount: z.number().int(),
    refund: ReturnRefund.nullable(),
  })
  .meta({ id: 'StoreReturn' });
export type StoreReturn = z.infer<typeof StoreReturn>;

export const StoreReturnBlock = z.enum([
  'disabled',
  'not_delivered',
  'window_closed',
  'pending',
  'nothing_left',
]);
export type StoreReturnBlock = z.infer<typeof StoreReturnBlock>;

/** What the shopper can do with one order, and the returns already asked for. */
export const StoreOrderReturns = z
  .object({
    /** Why nothing can be asked for now; null when a return can be requested. */
    blocked: StoreReturnBlock.nullable(),
    windowEndsAt: z.iso.datetime().nullable(),
    items: z.array(
      z.object({
        orderLineId: z.uuid(),
        productTitle: z.string(),
        variantLabel: z.string().nullable(),
        returnable: z.boolean(),
        /** How many of this line can still be returned. */
        maxQuantity: z.number().int().min(0),
      }),
    ),
    returns: z.array(StoreReturn),
  })
  .meta({ id: 'StoreOrderReturns' });
export type StoreOrderReturns = z.infer<typeof StoreOrderReturns>;

/** Single-paragraph or multi-line text from a person; other control characters are refused. */
const prose = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^(?:[^\p{Cc}]|[\t\n\r])*$/u, 'No control characters');

export const ReturnCreate = z
  .object({
    reason: ReturnReason,
    details: prose(1000).optional(),
    items: z
      .array(z.object({ orderLineId: z.uuid(), quantity: z.number().int().min(1).max(1000) }))
      .min(1)
      .max(100)
      .refine(
        (items) => new Set(items.map((i) => i.orderLineId)).size === items.length,
        'List each item once',
      ),
  })
  .meta({ id: 'ReturnCreate' });
export type ReturnCreate = z.infer<typeof ReturnCreate>;

/**
 * Body of `POST /api/v1/admin/returns`: staff filing a return for a shopper who asked by phone or
 * at the counter. The same rules apply as when the shopper files it.
 */
export const StaffReturnCreate = ReturnCreate.extend({ orderId: z.uuid() }).meta({
  id: 'StaffReturnCreate',
});
export type StaffReturnCreate = z.infer<typeof StaffReturnCreate>;

export const AdminReturnListQuery = PageQuery.extend({
  status: ReturnStatus.optional(),
});
export type AdminReturnListQuery = z.infer<typeof AdminReturnListQuery>;

export const AdminReturnSummary = z
  .object({
    id: z.uuid(),
    orderId: z.uuid(),
    orderNumber: z.number().int(),
    name: z.string(),
    status: ReturnStatus,
    reason: ReturnReason,
    createdAt: z.iso.datetime(),
    itemCount: z.number().int(),
    /** What was paid for the returned units, delivery not included. */
    value: Price,
  })
  .meta({ id: 'AdminReturnSummary' });
export type AdminReturnSummary = z.infer<typeof AdminReturnSummary>;
export const AdminReturnPage = pageOf(AdminReturnSummary).meta({ id: 'AdminReturnPage' });
export type AdminReturnPage = z.infer<typeof AdminReturnPage>;

export const AdminReturn = z
  .object({
    id: z.uuid(),
    orderId: z.uuid(),
    orderNumber: z.number().int(),
    name: z.string(),
    email: z.string(),
    phone: z.string(),
    paymentMethod: PaymentMethod,
    paymentStatus: z.enum(['pending', 'paid']),
    status: ReturnStatus,
    reason: ReturnReason,
    details: z.string().nullable(),
    decisionNote: z.string().nullable(),
    createdAt: z.iso.datetime(),
    decidedAt: z.iso.datetime().nullable(),
    receivedAt: z.iso.datetime().nullable(),
    completedAt: z.iso.datetime().nullable(),
    items: z.array(
      z.object({
        id: z.uuid(),
        productTitle: z.string(),
        variantLabel: z.string().nullable(),
        sku: z.string().nullable(),
        quantity: z.number().int(),
        disposition: ReturnDisposition.nullable(),
      }),
    ),
    /** Paths on the dashboard host; they need the staff session. */
    photos: z.array(z.string()),
    value: Price,
    /**
     * The most that can be refunded for this return now: what was paid for the items, plus the
     * delivery charge not yet given back, never more than is left of the payment.
     */
    maxRefund: Price,
    refund: ReturnRefund.extend({ reference: z.string().nullable() }).nullable(),
  })
  .meta({ id: 'AdminReturn' });
export type AdminReturn = z.infer<typeof AdminReturn>;

export const ReturnDecision = z
  .object({
    /** Sent to the shopper. */
    note: prose(500).optional(),
  })
  .meta({ id: 'ReturnDecision' });
export type ReturnDecision = z.infer<typeof ReturnDecision>;

export const ReturnReceive = z
  .object({
    items: z
      .array(z.object({ itemId: z.uuid(), disposition: ReturnDisposition }))
      .min(1)
      .max(100),
  })
  .meta({ id: 'ReturnReceive' });
export type ReturnReceive = z.infer<typeof ReturnReceive>;

export const ReturnRefundRequest = z
  .object({
    /** 0 closes the return without a refund. */
    amount: Price,
    note: prose(500).optional(),
  })
  .meta({ id: 'ReturnRefundRequest' });
export type ReturnRefundRequest = z.infer<typeof ReturnRefundRequest>;
