import { z } from 'zod';
import { Price } from './catalog.js';

/**
 * The dashboard overview's four key figures (roadmap task 27), counted from real orders.
 *
 * A period is the last 30 days in the store's time zone: today and the 29 days before it, the
 * same days the order list shows for `from` = `current.from` and `to` = `current.to`. Cancelled
 * orders never count. Revenue is the sum of order totals (after discounts, with delivery), paid
 * or not: it is what shoppers ordered, not what was collected.
 */
export const SalesPeriod = z
  .object({
    /** First day, in the store's time zone. */
    from: z.iso.date(),
    /** Last day, inclusive. */
    to: z.iso.date(),
    revenue: Price,
    orders: z.number().int().min(0),
    /** Revenue divided by orders, rounded half up to a whole minor unit; `null` with no orders. */
    averageOrder: Price.nullable(),
  })
  .meta({ id: 'SalesPeriod' });
export type SalesPeriod = z.infer<typeof SalesPeriod>;

export const SalesOverview = z
  .object({
    /** The store's IANA time zone the days are counted in. */
    timezone: z.string(),
    /** The last 30 days, today included. */
    current: SalesPeriod,
    /** The 30 days before those. */
    previous: SalesPeriod,
    /**
     * Cash on delivery not yet marked received, on orders that are not cancelled, whenever they
     * were placed.
     */
    cashToCollect: z.object({
      amount: Price,
      orders: z.number().int().min(0),
      /** Of those, orders already handed to a courier (out for delivery or delivered). */
      withCourier: z.number().int().min(0),
    }),
  })
  .meta({ id: 'SalesOverview' });
export type SalesOverview = z.infer<typeof SalesOverview>;

/**
 * Money owed back to shoppers and not yet sent: refunds of cancelled orders, of returns, and of
 * payments that arrived after their order was cancelled. Needs `orders:refund`.
 */
export const RefundsOwed = z
  .object({
    count: z.number().int().min(0),
    /** Of those, payments that arrived after their order was cancelled. */
    late: z.number().int().min(0),
    /** Refunds in the store's currency only, added up. */
    amount: Price,
    /** The oldest ten. */
    items: z.array(
      z.object({
        refundId: z.uuid(),
        orderId: z.uuid(),
        orderNumber: z.number().int(),
        amount: Price,
        reason: z.string().nullable(),
        late: z.boolean(),
        createdAt: z.iso.datetime(),
      }),
    ),
  })
  .meta({ id: 'RefundsOwed' });
export type RefundsOwed = z.infer<typeof RefundsOwed>;
