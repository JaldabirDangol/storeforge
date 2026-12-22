import { member, supportPresence, supportSetting, type TenantTx } from '@storeforge/db';
import { and, eq, gt } from 'drizzle-orm';

/** A heartbeat older than this no longer counts as somebody being there. */
export const PRESENCE_MS = 60_000;

export async function chatEnabled(tx: TenantTx): Promise<boolean> {
  const [row] = await tx.select({ on: supportSetting.chatEnabled }).from(supportSetting);
  return row?.on === true;
}

/** True while at least one member of the store's staff is taking chats. */
export async function staffOnline(tx: TenantTx, tenantId: string): Promise<boolean> {
  const rows = await tx
    .select({ id: supportPresence.userId })
    .from(supportPresence)
    .innerJoin(
      member,
      and(eq(member.userId, supportPresence.userId), eq(member.organizationId, tenantId)),
    )
    .where(gt(supportPresence.seenAt, new Date(Date.now() - PRESENCE_MS)))
    .limit(1);
  return rows.length > 0;
}
