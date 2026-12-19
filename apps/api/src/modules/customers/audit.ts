import { auditLog, type TenantTx } from '@storeforge/db';

/**
 * Records a shopper account event in the store's audit log, in the same transaction. There is no
 * staff actor, and the row never carries the address, the name or the phone number.
 */
export async function auditCustomer(
  tx: TenantTx,
  tenantId: string,
  action: string,
  customerId: string,
  data: Record<string, unknown> = {},
): Promise<void> {
  await tx.insert(auditLog).values({
    tenantId,
    actorUserId: null,
    action,
    entityType: 'customer',
    entityId: customerId,
    data,
  });
}
