import { z } from 'zod';
import { Price } from './catalog.js';
import { PaymentMethod } from './checkout.js';
import { Money } from './money.js';

/** Sales reports and the order export. Days are counted in the store's time zone. */

export const MAX_REPORT_DAYS = 366;

export const SalesReportQuery = z.object({
  /** First day; 29 days before `to` when omitted. */
  from: z.iso.date().optional(),
  /** Last day, inclusive; today when omitted. */
  to: z.iso.date().optional(),
});
export type SalesReportQuery = z.infer<typeof SalesReportQuery>;

const count = z.number().int().min(0);

export const ReportProduct = z
  .object({
    /** Null for a product that has since been deleted. */
    productId: z.uuid().nullable(),
    title: z.string(),
    units: count,
    /** Line totals, before order discounts. */
    sales: Price,
  })
  .meta({ id: 'ReportProduct' });
export type ReportProduct = z.infer<typeof ReportProduct>;

export const SalesReport = z
  .object({
    timezone: z.string(),
    from: z.iso.date(),
    to: z.iso.date(),
    /** Orders placed in the range and not cancelled. */
    orders: count,
    /** Their totals: after discounts, with delivery, paid or not, less refunds (of returns, or parts given back). */
    revenue: Price,
    averageOrder: Price.nullable(),
    cancelledOrders: count,
    /** Cancelled orders as a share of all orders placed, 0 to 1; null with none. */
    cancellationRate: z.number().min(0).max(1).nullable(),
    /**
     * Goods only (no delivery). Counts the units that had a cost price when they were sold;
     * `sales` is what they sold for after their share of order discounts, less refunds of returns;
     * `cost` leaves out returned units that went back into stock.
     */
    profit: z.object({
      sales: Price,
      cost: Price,
      profit: Money,
      costedUnits: count,
      uncostedUnits: count,
    }),
    days: z.array(z.object({ date: z.iso.date(), orders: count, revenue: Price })),
    bestSellers: z.array(ReportProduct),
    /** Published products that sold the least, those that sold nothing first. */
    worstSellers: z.array(ReportProduct),
  })
  .meta({ id: 'SalesReport' });
export type SalesReport = z.infer<typeof SalesReport>;

export const OrderExportQuery = z.object({
  status: z.enum(['pending', 'confirmed', 'fulfilled', 'cancelled']).optional(),
  paymentMethod: PaymentMethod.optional(),
  paymentStatus: z.enum(['pending', 'paid']).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});
export type OrderExportQuery = z.infer<typeof OrderExportQuery>;
