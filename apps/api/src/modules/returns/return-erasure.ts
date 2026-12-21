import { Injectable } from '@nestjs/common';
import { OPEN_RETURN_STATUSES, returnPhoto, returnRequest, type TenantTx } from '@storeforge/db';
import { and, inArray } from 'drizzle-orm';
import { StorageService, discardFiles, photoKey } from '../../platform/storage/index.js';
import { RETURN_PHOTOS } from './returns.service.js';

/**
 * Returns on account deletion. Called by checkout's order erasure for the shopper's orders,
 * before their contact details are blanked. An open return needs those details.
 */
@Injectable()
export class ReturnErasure {
  constructor(private readonly storage: StorageService) {}

  async hasOpen(tx: TenantTx, orderIds: string[]): Promise<boolean> {
    if (orderIds.length === 0) return false;
    const [open] = await tx
      .select({ id: returnRequest.id })
      .from(returnRequest)
      .where(
        and(
          inArray(returnRequest.orderId, orderIds),
          inArray(returnRequest.status, [...OPEN_RETURN_STATUSES]),
        ),
      )
      .limit(1);
    return open !== undefined;
  }

  /** Removes photos and free text; returns what deletes the files once that is committed. */
  async erase(tx: TenantTx, tenantId: string, orderIds: string[]): Promise<() => Promise<void>> {
    const returns = orderIds.length
      ? await tx
          .select({ id: returnRequest.id })
          .from(returnRequest)
          .where(inArray(returnRequest.orderId, orderIds))
      : [];
    const ids = returns.map((r) => r.id);
    if (ids.length === 0) return () => Promise.resolve();
    await tx
      .update(returnRequest)
      .set({ details: null, decisionNote: null })
      .where(inArray(returnRequest.id, ids));
    const photos = await tx
      .delete(returnPhoto)
      .where(inArray(returnPhoto.returnId, ids))
      .returning();
    const keys = photos.map((p) => photoKey(tenantId, RETURN_PHOTOS, p.assetKey, p.width));
    return () => discardFiles(this.storage, keys);
  }
}
