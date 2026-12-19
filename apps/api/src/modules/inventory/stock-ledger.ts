import {
  MAX_STOCK,
  inventoryLevel,
  inventoryMovement,
  uuidv7,
  type TenantTx,
} from '@storeforge/db';
import type { MovementReason } from '@storeforge/db';
import { and, eq, gte, sql } from 'drizzle-orm';
import { insufficientStock, pgError } from './problems.js';

/** Who or what moved the stock; one of `actorUserId` or `reference` is normally set. */
export interface MovementSource {
  reason: MovementReason;
  note?: string | null;
  actorUserId?: string | null;
  reference?: { type: string; id: string } | null;
}

export interface AppliedMovement {
  id: string;
  variantId: string;
  delta: number;
  balanceAfter: number;
  reason: MovementReason;
  note: string | null;
  actorUserId: string | null;
  reference: { type: string; id: string } | null;
  createdAt: Date;
}

/**
 * Applies `delta` to one variant's stock inside the caller's transaction and appends the ledger
 * row. Each branch is one SQL statement that reads and writes the level together, so concurrent
 * callers queue on the row lock and no update is lost; the result is never below zero because the
 * decrement carries `available >= qty` and the table has a CHECK.
 *
 * Returns undefined when a decrement would take stock below zero (nothing is written then); the
 * caller decides how to report it. Throws a 409 `INSUFFICIENT_STOCK` when an increase would pass
 * the stock limit.
 */
export async function applyDelta(
  tx: TenantTx,
  tenantId: string,
  variantId: string,
  delta: number,
  source: MovementSource,
): Promise<AppliedMovement | undefined> {
  const now = new Date();
  let balance: number | undefined;
  if (delta < 0) {
    const [row] = await tx
      .update(inventoryLevel)
      .set({ available: sql`${inventoryLevel.available} + ${delta}`, updatedAt: now })
      .where(
        and(
          eq(inventoryLevel.tenantId, tenantId),
          eq(inventoryLevel.variantId, variantId),
          gte(inventoryLevel.available, -delta),
        ),
      )
      .returning({ available: inventoryLevel.available });
    balance = row?.available;
  } else {
    try {
      const [row] = await tx
        .insert(inventoryLevel)
        .values({ tenantId, variantId, available: delta, updatedAt: now })
        .onConflictDoUpdate({
          target: [inventoryLevel.tenantId, inventoryLevel.variantId],
          set: { available: sql`${inventoryLevel.available} + ${delta}`, updatedAt: now },
        })
        .returning({ available: inventoryLevel.available });
      balance = row?.available;
    } catch (err) {
      if (pgError(err)?.constraint === 'inventory_level_available_check') {
        throw insufficientStock(`Stock cannot be higher than ${MAX_STOCK}.`);
      }
      throw err;
    }
  }
  if (balance === undefined) return undefined;
  const movement: AppliedMovement = {
    id: uuidv7(),
    variantId,
    delta,
    balanceAfter: balance,
    reason: source.reason,
    note: source.note ?? null,
    actorUserId: source.actorUserId ?? null,
    reference: source.reference ?? null,
    createdAt: now,
  };
  await tx.insert(inventoryMovement).values({
    tenantId,
    id: movement.id,
    variantId,
    delta,
    balanceAfter: balance,
    reason: source.reason,
    note: movement.note,
    actorUserId: movement.actorUserId,
    referenceType: movement.reference?.type ?? null,
    referenceId: movement.reference?.id ?? null,
    createdAt: now,
  });
  return movement;
}
