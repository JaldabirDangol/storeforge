import { customer, order } from '@storeforge/db';
import { and, eq, isNull, or, sql } from 'drizzle-orm';

/**
 * Which orders belong to a customer, for reads only: orders on the account, plus guest orders with
 * the same email address. A `customer` row exists only for a verified address, and these are the
 * orders the next sign-in may claim (authentication.md, "Claiming"). Nothing is written here.
 */
export const ordersOfCustomer = and(
  eq(order.tenantId, customer.tenantId),
  or(
    eq(order.customerId, customer.id),
    and(isNull(order.customerId), sql`lower(${order.email}) = ${customer.email}`),
  ),
)!;
