import { Injectable } from '@nestjs/common';
import { supportTicket, type TenantTx } from '@storeforge/db';
import { and, inArray, isNull } from 'drizzle-orm';

/**
 * Tickets about the orders of an account being deleted that are not on the account: staff can link
 * a ticket sent from another address. Called by checkout's order erasure, while the orders are
 * still found as the shopper's. A ticket on somebody else's account stays with them.
 */
@Injectable()
export class SupportErasure {
  async erase(tx: TenantTx, orderIds: string[]): Promise<void> {
    if (orderIds.length === 0) return;
    await tx
      .delete(supportTicket)
      .where(and(inArray(supportTicket.orderId, orderIds), isNull(supportTicket.customerId)));
  }
}
