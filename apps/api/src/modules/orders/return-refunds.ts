import { order } from '@storeforge/db';
import { sql } from 'drizzle-orm';

/**
 * What an order gave back: refunds of returns, delivery included, and parts staff gave back.
 * Counted from the moment the refund is decided, sent or not. Each refund is one row, so none is
 * counted twice. For use in a query whose `from` or join is `order`, with cancelled orders left
 * out. The names are written out because Drizzle drops the table from a column in a query of one
 * table.
 */
const refunded = sql`coalesce((select sum(r.amount) from app.refund r
  where r.tenant_id = ${order}.tenant_id and r.order_id = ${order}.id), 0)`;

/** An order's total less what was given back. */
export const netTotal = sql`(${order}.total - ${refunded})`;
