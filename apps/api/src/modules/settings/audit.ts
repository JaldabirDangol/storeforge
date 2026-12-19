import { auditLog, type TenantTx } from '@storeforge/db';
import type { TenantContextOf } from '../../platform/auth/index.js';

/** Records a staff action in the tenant's audit log, in the same transaction as the change. */
export async function audit(
  tx: TenantTx,
  ctx: TenantContextOf,
  action: string,
  entityType: string,
  entityId: string,
  data: Record<string, unknown> = {},
): Promise<void> {
  await tx.insert(auditLog).values({
    tenantId: ctx.tenantId,
    actorUserId: ctx.userId,
    action,
    entityType,
    entityId,
    data,
  });
}
