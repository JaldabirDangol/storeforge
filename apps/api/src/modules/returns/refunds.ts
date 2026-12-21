import { refund, type TenantTx } from '@storeforge/db';

/**
 * The one place a refund of a return is written, in the manual refund flow: the row says what is
 * owed, staff send the money outside the platform and then record it
 * (`POST /admin/returns/{id}/refund/paid`).
 *
 * A payment provider's refund plugs in after this row is committed, never inside the transaction:
 * call the provider with the row's amount, keyed by the return id so a retry cannot pay twice,
 * and on success set `paid_at` and `paid_reference` as `ReturnsService.payRefund` does.
 */
export async function recordReturnRefund(
  tx: TenantTx,
  input: {
    tenantId: string;
    orderId: string;
    returnId: string;
    amount: number;
    currency: string;
    createdByUserId: string;
  },
): Promise<void> {
  await tx.insert(refund).values(input);
}
