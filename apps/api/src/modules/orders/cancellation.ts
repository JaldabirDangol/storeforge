import { Injectable } from '@nestjs/common';
import { order, orderLine, type TenantTx } from '@storeforge/db';
import { eq } from 'drizzle-orm';
import { DiscountsService } from '../discounts/index.js';
import { InventoryService } from '../inventory/index.js';
import { syncLoyalty } from '../loyalty/index.js';
import { refundableAmount, requestRefund } from './refunds.js';

/**
 * What cancelling an order does, whoever asked: the stock returns, the discount use and any loyalty
 * points are given back and a paid order gets a refund record. The caller holds the order's row lock, has checked that
 * the order may be cancelled, and writes the history, audit row and mail.
 */
@Injectable()
export class OrderCancellation {
  constructor(
    private readonly inventory: InventoryService,
    private readonly discounts: DiscountsService,
  ) {}

  async apply(
    tx: TenantTx,
    tenantId: string,
    orderId: string,
    /** The staff member, or null when the shopper cancelled. */
    actorUserId: string | null,
  ): Promise<void> {
    await tx
      .update(order)
      .set({ status: 'cancelled', updatedAt: new Date() })
      .where(eq(order.id, orderId));
    const lines = await tx.select().from(orderLine).where(eq(orderLine.orderId, orderId));
    await this.inventory.restock(
      tx,
      tenantId,
      // A deleted variant has no stock to return to.
      lines.flatMap((l) => (l.variantId ? [{ variantId: l.variantId, quantity: l.quantity }] : [])),
      { type: 'order', id: orderId },
      actorUserId,
    );
    await this.discounts.release(tx, orderId);
    const owed = await refundableAmount(tx, orderId);
    if (owed > 0) {
      await requestRefund(tx, {
        tenantId,
        orderId,
        amount: owed,
        actorUserId,
        reason: 'Order cancelled',
      });
    }
    await syncLoyalty(tx, orderId);
  }
}
