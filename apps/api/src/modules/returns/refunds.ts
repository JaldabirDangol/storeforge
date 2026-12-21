import type { TenantTx } from '@storeforge/db';
import { requestRefund } from '../orders/index.js';

/**
 * The one place a refund of a return is written. It goes through `requestRefund`, so the refunds
 * of an order, its returns included, never add up to more than was paid. The row says what is
 * owed. Staff then either send it through the payment provider
 * (`POST /admin/orders/{id}/refunds/{refundId}/send`) or send the money themselves and record it
 * (`POST /admin/returns/{id}/refund/paid`).
 */
export async function recordReturnRefund(
  tx: TenantTx,
  input: {
    tenantId: string;
    orderId: string;
    returnId: string;
    amount: number;
    createdByUserId: string;
  },
): Promise<void> {
  const { createdByUserId: actorUserId, ...refundOf } = input;
  await requestRefund(tx, { ...refundOf, actorUserId, reason: 'Return' });
}
