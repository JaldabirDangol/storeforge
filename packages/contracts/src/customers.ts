import { z } from 'zod';
import { Money } from './money.js';
import { PageQuery, pageOf } from './pagination.js';

/** Customers in the dashboard (roadmap task 25): read only. */

export const CustomerListQuery = PageQuery.extend({
  /** Matches part of the name, email address or phone number. */
  q: z.string().trim().min(1).max(100).optional(),
});
export type CustomerListQuery = z.infer<typeof CustomerListQuery>;

export const CustomerSummary = z
  .object({
    id: z.uuid(),
    /** Null for a shopper who signed up with a phone number. */
    email: z.string().nullable(),
    name: z.string().nullable(),
    /** The sign-in number, else the profile's, else the one on the latest order. */
    phone: z.string().nullable(),
    /** From the delivery address of the latest order. */
    district: z.string().nullable(),
    /** Orders that are not cancelled. */
    orderCount: z.number().int().min(0),
    /** The total of those orders, paid or not. */
    totalSpent: Money,
    lastOrderAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'CustomerSummary' });
export type CustomerSummary = z.infer<typeof CustomerSummary>;
export const CustomerPage = pageOf(CustomerSummary).meta({ id: 'CustomerPage' });

export const CustomerAddress = z
  .object({
    name: z.string(),
    phone: z.string(),
    province: z.string(),
    district: z.string(),
    municipality: z.string(),
    street: z.string(),
    landmark: z.string().nullable(),
  })
  .meta({ id: 'CustomerAddress' });
export type CustomerAddress = z.infer<typeof CustomerAddress>;

export const CustomerDetail = CustomerSummary.extend({
  /** Delivery address of the latest order. */
  lastAddress: CustomerAddress.nullable(),
}).meta({ id: 'CustomerDetail' });
export type CustomerDetail = z.infer<typeof CustomerDetail>;

export const CustomerOrder = z
  .object({
    id: z.uuid(),
    number: z.number().int(),
    status: z.enum(['pending', 'confirmed', 'fulfilled', 'cancelled']),
    paymentStatus: z.enum(['pending', 'paid']).nullable(),
    total: Money,
    /** A guest order with this email address that the account has not claimed. */
    guest: z.boolean(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'CustomerOrder' });
export type CustomerOrder = z.infer<typeof CustomerOrder>;
export const CustomerOrderPage = pageOf(CustomerOrder).meta({ id: 'CustomerOrderPage' });
