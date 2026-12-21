import { order } from '@storeforge/db';
import { sql } from 'drizzle-orm';

/**
 * What an order gave back through returns, delivery included: counted from the moment the refund
 * is decided, sent or not. For use in a query whose `from` or join is `order`. The names are
 * written out because Drizzle drops the table from a column in a query of one table.
 */
export const returnRefunded = sql`coalesce((select sum(r.amount) from app.refund r
  where r.tenant_id = ${order}.tenant_id and r.order_id = ${order}.id and r.return_id is not null), 0)`;

/** An order's total less what returns gave back. */
export const netTotal = sql`(${order}.total - ${returnRefunded})`;
