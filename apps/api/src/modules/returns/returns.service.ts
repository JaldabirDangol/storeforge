import { Inject, Injectable } from '@nestjs/common';
import {
  MAX_RETURN_PHOTOS,
  type ReturnCreate,
  type StoreOrderReturns,
  type StoreReturnBlock,
} from '@storeforge/contracts';
import {
  auditLog,
  createTenantDb,
  order,
  orderEvent,
  orderLine,
  payment,
  refund,
  returnItem,
  returnPhoto,
  returnRequest,
  uuidv7,
  type ReturnStatus,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type pg from 'pg';
import { PG_POOL } from '../../platform/db/index.js';
import {
  StorageService,
  discardFiles,
  photoKey,
  storePhoto,
} from '../../platform/storage/index.js';
import { queueReturnMail } from '../notifications/index.js';
import { paidPerLine, unitsValue } from './amounts.js';
import { orderByToken, policyOf, windowEnd } from './eligibility.js';
import * as problems from './problems.js';

export const RETURN_PHOTOS = 'return-photos';

/** Who is asking: the signed-in shopper, or a guest holding the order's link. */
export type ReturnAccess = { tenantId: string; orderId: string } & (
  { customerId: string } | { token: string } | { staffUserId: string }
);

type OrderRow = typeof order.$inferSelect;

/** What a shopper does about returning their own order. */
@Injectable()
export class ShopperReturnsService {
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly storage: StorageService,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  view(access: ReturnAccess): Promise<StoreOrderReturns> {
    return this.tenantDb.run({ tenantId: access.tenantId }, async (tx) =>
      this.state(tx, await this.open(tx, access, false)),
    );
  }

  /**
   * A return a member of staff files for a shopper who asked by phone or at the counter. The
   * same checks apply as when the shopper files it, and the refund caps apply later, when the
   * refund is decided.
   */
  createForShopper(
    tenantId: string,
    orderId: string,
    staffUserId: string,
    input: ReturnCreate,
  ): Promise<string> {
    return this.file({ tenantId, orderId, staffUserId }, input).then((made) => made.returnId);
  }

  async create(access: ReturnAccess, input: ReturnCreate): Promise<StoreOrderReturns> {
    return (await this.file(access, input)).state;
  }

  private file(
    access: ReturnAccess,
    input: ReturnCreate,
  ): Promise<{ returnId: string; state: StoreOrderReturns }> {
    const { tenantId, orderId } = access;
    return this.tenantDb.run({ tenantId }, async (tx) => {
      // The row lock makes two requests for one order take turns.
      const row = await this.open(tx, access, true);
      const state = await this.state(tx, row);
      if (state.blocked) throw problems.notAllowed(BLOCKED[state.blocked]);
      const lines = await tx
        .select()
        .from(orderLine)
        .where(eq(orderLine.orderId, orderId))
        .orderBy(asc(orderLine.position));
      const used = await usedQuantities(tx, orderId);
      const paid = paidPerLine(lines, row.discountAmount);
      let itemsAmount = 0;
      for (const item of input.items) {
        const line = lines.find((l) => l.id === item.orderLineId);
        if (!line) throw problems.unknownItem();
        const max = state.items.find((i) => i.orderLineId === line.id)!.maxQuantity;
        if (item.quantity > max) throw problems.tooMany();
        itemsAmount += unitsValue(
          paid.get(line.id)!,
          line.quantity,
          used.get(line.id) ?? 0,
          item.quantity,
        );
      }
      const returnId = uuidv7();
      await tx.insert(returnRequest).values({
        tenantId,
        id: returnId,
        orderId,
        reason: input.reason,
        details: input.details ?? null,
        itemsAmount,
      });
      await tx.insert(returnItem).values(input.items.map((i) => ({ tenantId, returnId, ...i })));
      await this.record(
        tx,
        tenantId,
        orderId,
        returnId,
        'return.request',
        'staffUserId' in access ? 'Return requested by staff for the shopper' : 'Return requested',
        'staffUserId' in access ? access.staffUserId : null,
      );
      await queueReturnMail(tx, tenantId, { orderId, returnId, step: 'requested' });
      return { returnId, state: await this.state(tx, row) };
    });
  }

  /** The shopper withdraws a return the store has not received yet. */
  cancel(access: ReturnAccess, returnId: string): Promise<StoreOrderReturns> {
    const { tenantId, orderId } = access;
    return this.tenantDb.run({ tenantId }, async (tx) => {
      const row = await this.open(tx, access, true);
      const found = await this.ownReturn(tx, orderId, returnId);
      if (found.status !== 'requested' && found.status !== 'approved') {
        throw problems.invalidState('This return can no longer be cancelled.');
      }
      await tx
        .update(returnRequest)
        .set({ status: 'cancelled', updatedAt: new Date() })
        .where(eq(returnRequest.id, returnId));
      await this.record(tx, tenantId, orderId, returnId, 'return.cancel', 'Return cancelled');
      await queueReturnMail(tx, tenantId, { orderId, returnId, step: 'cancelled' });
      return this.state(tx, row);
    });
  }

  /** Attaches one photo, while the store has not answered. */
  async addPhoto(
    access: ReturnAccess,
    returnId: string,
    upload: Buffer,
  ): Promise<StoreOrderReturns> {
    const { tenantId, orderId } = access;
    const room = async (tx: TenantTx) => {
      const row = await this.open(tx, access, true);
      const found = await this.ownReturn(tx, orderId, returnId);
      if (found.status !== 'requested') {
        throw problems.invalidState('Photos can be added until the store answers.');
      }
      const [count] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(returnPhoto)
        .where(eq(returnPhoto.returnId, returnId));
      if (count!.n >= MAX_RETURN_PHOTOS) throw problems.photoLimit();
      return row;
    };
    // Refuse before spending CPU on the picture.
    await this.tenantDb.run({ tenantId }, room);
    const photo = await storePhoto(this.storage, tenantId, RETURN_PHOTOS, upload);
    try {
      return await this.tenantDb.run({ tenantId }, async (tx) => {
        const row = await room(tx);
        await tx.insert(returnPhoto).values({ tenantId, returnId, ...photo });
        return this.state(tx, row);
      });
    } catch (err) {
      await discardFiles(this.storage, [
        photoKey(tenantId, RETURN_PHOTOS, photo.assetKey, photo.width),
      ]);
      throw err;
    }
  }

  /** The order, if this shopper may see it; anything else looks like it does not exist. */
  private async open(tx: TenantTx, access: ReturnAccess, lock: boolean): Promise<OrderRow> {
    let mine;
    if ('staffUserId' in access) {
      mine = eq(order.id, access.orderId);
    } else if ('token' in access) {
      if (!(await orderByToken(tx, access.orderId, access.token))) throw problems.orderNotFound();
      mine = eq(order.id, access.orderId);
    } else {
      mine = and(eq(order.id, access.orderId), eq(order.customerId, access.customerId));
    }
    const query = tx.select().from(order).where(mine);
    const [row] = await (lock ? query.for('update') : query);
    if (!row) throw problems.orderNotFound();
    return row;
  }

  private async ownReturn(tx: TenantTx, orderId: string, returnId: string) {
    const [found] = await tx
      .select()
      .from(returnRequest)
      .where(and(eq(returnRequest.id, returnId), eq(returnRequest.orderId, orderId)));
    if (!found) throw problems.returnNotFound();
    return found;
  }

  private async record(
    tx: TenantTx,
    tenantId: string,
    orderId: string,
    returnId: string,
    action: string,
    note: string,
    staffUserId: string | null = null,
  ): Promise<void> {
    await tx.insert(orderEvent).values({
      tenantId,
      orderId,
      type: 'note',
      note,
      ...(staffUserId ? { actorUserId: staffUserId } : {}),
    });
    await tx.insert(auditLog).values({
      tenantId,
      actorUserId: staffUserId,
      action,
      entityType: 'return',
      entityId: returnId,
      data: { orderId, by: staffUserId ? 'staff' : 'shopper' },
    });
  }

  private async state(tx: TenantTx, row: OrderRow): Promise<StoreOrderReturns> {
    const policy = await policyOf(tx);
    const end = await windowEnd(tx, row.id, policy.windowDays);
    const lines = await tx
      .select()
      .from(orderLine)
      .where(eq(orderLine.orderId, row.id))
      .orderBy(asc(orderLine.position));
    const used = await usedQuantities(tx, row.id);
    const items = lines.map((l) => ({
      orderLineId: l.id,
      productTitle: l.productTitle,
      variantLabel: l.variantLabel,
      returnable: l.returnable,
      maxQuantity: l.returnable ? Math.max(0, l.quantity - (used.get(l.id) ?? 0)) : 0,
    }));
    const returns = await tx
      .select()
      .from(returnRequest)
      .where(eq(returnRequest.orderId, row.id))
      .orderBy(asc(returnRequest.createdAt), asc(returnRequest.id));
    const ids = returns.map((r) => r.id);
    const returned = ids.length
      ? await tx.select().from(returnItem).where(inArray(returnItem.returnId, ids))
      : [];
    const photos = ids.length
      ? await tx
          .select({ returnId: returnPhoto.returnId })
          .from(returnPhoto)
          .where(inArray(returnPhoto.returnId, ids))
      : [];
    const refunds = await tx.select().from(refund).where(eq(refund.orderId, row.id));
    const [paid] = await tx.select().from(payment).where(eq(payment.orderId, row.id));

    const blocked: StoreReturnBlock | null = !policy.enabled
      ? 'disabled'
      : row.status !== 'fulfilled' || !end || !paid
        ? 'not_delivered'
        : end.getTime() < Date.now()
          ? 'window_closed'
          : returns.some((r) => r.status === 'requested')
            ? 'pending'
            : items.every((i) => i.maxQuantity === 0)
              ? 'nothing_left'
              : null;
    return {
      blocked,
      windowEndsAt: policy.enabled && end ? end.toISOString() : null,
      items,
      returns: returns.map((r) => {
        const owed = refunds.find((f) => f.returnId === r.id);
        return {
          id: r.id,
          status: r.status,
          reason: r.reason,
          details: r.details,
          decisionNote: r.decisionNote,
          createdAt: r.createdAt.toISOString(),
          items: lines.flatMap((l) => {
            const item = returned.find((i) => i.returnId === r.id && i.orderLineId === l.id);
            return item
              ? [
                  {
                    productTitle: l.productTitle,
                    variantLabel: l.variantLabel,
                    quantity: item.quantity,
                  },
                ]
              : [];
          }),
          photoCount: photos.filter((p) => p.returnId === r.id).length,
          refund: owed
            ? {
                amount: { amount: owed.amount, currency: owed.currency },
                paidAt: owed.paidAt?.toISOString() ?? null,
              }
            : null,
        };
      }),
    };
  }
}

const BLOCKED: Record<StoreReturnBlock, string> = {
  disabled: 'This store does not take return requests.',
  not_delivered: 'Only a delivered order can be returned.',
  window_closed: 'The time to return this order has passed.',
  pending: 'A return of this order is already waiting for the store.',
  nothing_left: 'There is nothing left to return on this order.',
};

/** Units per order line already in a return. A declined one counts; a cancelled one does not. */
async function usedQuantities(tx: TenantTx, orderId: string): Promise<Map<string, number>> {
  const cancelled: ReturnStatus = 'cancelled';
  const rows = await tx
    .select({
      lineId: returnItem.orderLineId,
      quantity: sql<number>`sum(${returnItem.quantity})::int`,
    })
    .from(returnItem)
    .innerJoin(returnRequest, eq(returnRequest.id, returnItem.returnId))
    .where(and(eq(returnRequest.orderId, orderId), sql`${returnRequest.status} <> ${cancelled}`))
    .groupBy(returnItem.orderLineId);
  return new Map(rows.map((r) => [r.lineId, r.quantity]));
}
