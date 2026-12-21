import { Inject, Injectable } from '@nestjs/common';
import type {
  AdminReturn,
  AdminReturnListQuery,
  AdminReturnPage,
  ProductReturnEligibility,
  ReturnDecision,
  ReturnPolicy,
  ReturnReceive,
  ReturnRefundRequest,
} from '@storeforge/contracts';
import {
  auditLog,
  createTenantDb,
  order,
  orderEvent,
  orderLine,
  payment,
  product,
  refund,
  returnExclusion,
  returnItem,
  returnPhoto,
  returnPolicy,
  returnRequest,
  type ReturnMailStep,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type pg from 'pg';
import { z } from 'zod';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { buildPage, cursorCodec } from '../../platform/http/index.js';
import { StorageService, photoKey, type StoredFile } from '../../platform/storage/index.js';
import { InventoryService } from '../inventory/index.js';
import { syncLoyalty } from '../loyalty/index.js';
import { queueReturnMail } from '../notifications/index.js';
import { refundCap } from './amounts.js';
import { policyOf } from './eligibility.js';
import * as problems from './problems.js';
import { recordReturnRefund } from './refunds.js';
import { RETURN_PHOTOS } from './returns.service.js';

const cursors = cursorCodec('admin.returns', z.tuple([z.iso.datetime(), z.uuid()]));

type ReturnRow = typeof returnRequest.$inferSelect;
interface Locked {
  found: ReturnRow;
  placed: typeof order.$inferSelect;
}

/** Where the dashboard reads a return photo (needs the staff session). */
export const adminReturnPhotoPath = (assetKey: string, width: number) =>
  `/api/v1/admin/returns/photos/${assetKey}/w${width}.webp`;

/**
 * Staff work on returns. Every step locks the order, as the shopper's requests and account
 * deletion do, so steps on one order run one after the other.
 */
@Injectable()
export class AdminReturnsService {
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly inventory: InventoryService,
    private readonly storage: StorageService,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  list(ctx: TenantContextOf, query: AdminReturnListQuery): Promise<AdminReturnPage> {
    return this.tenantDb.run(ctx, async (tx) => {
      const after = cursors.decode(query.cursor);
      const rows = await tx
        .select({
          row: returnRequest,
          // A JavaScript date drops microseconds, which would skip rows between two pages.
          at: sql<string>`to_char(${returnRequest.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
          number: order.number,
          name: order.name,
          currency: order.currency,
          itemCount: sql<number>`(select coalesce(sum(i.quantity), 0)::int from app.return_item i
            where i.tenant_id = ${returnRequest.tenantId} and i.return_id = ${returnRequest.id})`,
        })
        .from(returnRequest)
        .innerJoin(order, eq(order.id, returnRequest.orderId))
        .where(
          and(
            query.status && eq(returnRequest.status, query.status),
            after
              ? sql`(${returnRequest.createdAt}, ${returnRequest.id}) < (${after[0]}::timestamptz, ${after[1]}::uuid)`
              : undefined,
          ),
        )
        .orderBy(desc(returnRequest.createdAt), desc(returnRequest.id))
        .limit(query.limit + 1);
      const page = buildPage(rows, query.limit, (r) => [r.at, r.row.id], cursors);
      return {
        page: page.page,
        data: page.data.map((r) => ({
          id: r.row.id,
          orderId: r.row.orderId,
          orderNumber: r.number,
          name: r.name,
          status: r.row.status,
          reason: r.row.reason,
          createdAt: r.row.createdAt.toISOString(),
          itemCount: r.itemCount,
          value: { amount: r.row.itemsAmount, currency: r.currency },
        })),
      };
    });
  }

  get(ctx: TenantContextOf, id: string): Promise<AdminReturn> {
    return this.tenantDb.run(ctx, (tx) => this.detail(tx, id));
  }

  approve(ctx: TenantContextOf, id: string, input: ReturnDecision): Promise<AdminReturn> {
    return this.decide(ctx, id, 'approved', input.note ?? null);
  }

  reject(ctx: TenantContextOf, id: string, input: ReturnDecision): Promise<AdminReturn> {
    return this.decide(ctx, id, 'rejected', input.note ?? null);
  }

  /** Closes an approved return whose items never arrived. */
  cancel(ctx: TenantContextOf, id: string, input: ReturnDecision): Promise<AdminReturn> {
    return this.change(ctx, id, async (tx, { found }) => {
      if (found.status !== 'approved') {
        throw problems.invalidState('Only an approved return can be cancelled.');
      }
      await this.set(tx, id, {
        status: 'cancelled',
        ...(input.note ? { decisionNote: input.note } : {}),
      });
      await this.step(tx, ctx, found, 'return.cancel', 'cancelled', input.note ?? null);
    });
  }

  receive(ctx: TenantContextOf, id: string, input: ReturnReceive): Promise<AdminReturn> {
    return this.change(ctx, id, async (tx, { found }) => {
      if (found.status !== 'approved') {
        throw problems.invalidState('Only an approved return can be received.');
      }
      const items = await tx
        .select({ id: returnItem.id, quantity: returnItem.quantity, line: orderLine })
        .from(returnItem)
        .innerJoin(orderLine, eq(orderLine.id, returnItem.orderLineId))
        .where(eq(returnItem.returnId, id));
      const chosen = new Map(input.items.map((i) => [i.itemId, i.disposition]));
      if (
        chosen.size !== items.length ||
        input.items.length !== items.length ||
        items.some((i) => !chosen.has(i.id))
      ) {
        throw problems.itemsMismatch();
      }
      for (const item of items) {
        await tx
          .update(returnItem)
          .set({ disposition: chosen.get(item.id)! })
          .where(eq(returnItem.id, item.id));
      }
      // Written-off units left the stock when they were sold; a deleted variant has no stock.
      await this.inventory.restock(
        tx,
        ctx.tenantId,
        items.flatMap((i) =>
          chosen.get(i.id) === 'restock' && i.line.variantId
            ? [{ variantId: i.line.variantId, quantity: i.quantity }]
            : [],
        ),
        { type: 'return', id },
        ctx.userId,
        'order_returned',
      );
      await this.set(tx, id, { status: 'received', receivedAt: new Date() });
      await this.step(tx, ctx, found, 'return.receive', 'received', null);
    });
  }

  /** Decides the refund of a received return: an amount still to be sent, or nothing. */
  refund(ctx: TenantContextOf, id: string, input: ReturnRefundRequest): Promise<AdminReturn> {
    return this.change(ctx, id, async (tx, { found, placed }) => {
      if (found.status !== 'received') {
        throw problems.invalidState('Only a received return can be refunded.');
      }
      const { amount, currency } = input.amount;
      if (currency !== placed.currency) throw problems.wrongCurrency();
      if (amount > 0) {
        const [paid] = await tx.select().from(payment).where(eq(payment.orderId, placed.id));
        if (paid?.status !== 'paid') throw problems.paymentNotReceived();
        if (amount > (await this.maxRefund(tx, found, placed))) throw problems.refundTooHigh();
        await recordReturnRefund(tx, {
          tenantId: ctx.tenantId,
          orderId: placed.id,
          returnId: id,
          amount,
          createdByUserId: ctx.userId,
        });
      }
      await this.set(tx, id, {
        status: 'completed',
        completedAt: new Date(),
        ...(input.note ? { decisionNote: input.note } : {}),
      });
      // Again now it is completed: an order paid by points alone has no refund to go by.
      await syncLoyalty(tx, placed.id);
      await this.step(
        tx,
        ctx,
        found,
        'return.refund',
        'completed',
        input.note ?? null,
        amount || null,
      );
    });
  }

  /** Records that the refund of a return was sent back. Once only. */
  payRefund(ctx: TenantContextOf, id: string, reference: string | undefined): Promise<AdminReturn> {
    return this.change(ctx, id, async (tx, { found }) => {
      const [owed] = await tx.select().from(refund).where(eq(refund.returnId, id));
      if (!owed || owed.paidAt) throw problems.invalidState('This return has no refund to pay.');
      // The provider may be sending it this minute: recording it now could pay it twice.
      if (
        owed.providerState === 'sending' &&
        owed.providerSentAt &&
        Date.now() - owed.providerSentAt.getTime() < 5 * 60_000
      ) {
        throw problems.invalidState('This refund is being sent. Try again in a few minutes.');
      }
      await tx
        .update(refund)
        .set({
          paidAt: new Date(),
          paidReference: reference ?? null,
          paidByUserId: ctx.userId,
          providerState: null,
        })
        .where(eq(refund.returnId, id));
      await this.set(tx, id, {});
      await this.step(tx, ctx, found, 'return.refund_paid', 'refund_sent', null, owed.amount);
    });
  }

  policy(ctx: TenantContextOf): Promise<ReturnPolicy> {
    return this.tenantDb.run(ctx, (tx) => policyOf(tx));
  }

  setPolicy(ctx: TenantContextOf, input: ReturnPolicy): Promise<ReturnPolicy> {
    return this.tenantDb.run(ctx, async (tx) => {
      await tx
        .insert(returnPolicy)
        .values({ tenantId: ctx.tenantId, ...input })
        .onConflictDoUpdate({
          target: returnPolicy.tenantId,
          set: { ...input, updatedAt: new Date() },
        });
      await this.audit(tx, ctx, 'return.policy', 'return_policy', ctx.tenantId, { ...input });
      return input;
    });
  }

  eligibility(ctx: TenantContextOf, productId: string): Promise<ProductReturnEligibility> {
    return this.tenantDb.run(ctx, async (tx) => {
      await assertProduct(tx, productId);
      const [excluded] = await tx
        .select()
        .from(returnExclusion)
        .where(eq(returnExclusion.productId, productId));
      return { returnable: !excluded };
    });
  }

  /** Applies to orders placed from now on; a placed order keeps what it was bought with. */
  setEligibility(
    ctx: TenantContextOf,
    productId: string,
    input: ProductReturnEligibility,
  ): Promise<ProductReturnEligibility> {
    return this.tenantDb.run(ctx, async (tx) => {
      await assertProduct(tx, productId);
      if (input.returnable) {
        await tx.delete(returnExclusion).where(eq(returnExclusion.productId, productId));
      } else {
        await tx
          .insert(returnExclusion)
          .values({ tenantId: ctx.tenantId, productId })
          .onConflictDoNothing();
      }
      await this.audit(tx, ctx, 'return.eligibility', 'product', productId, { ...input });
      return input;
    });
  }

  async photo(tenantId: string, assetKey: string, file: string): Promise<StoredFile | null> {
    const [row] = await this.tenantDb.run({ tenantId }, (tx) =>
      tx.select().from(returnPhoto).where(eq(returnPhoto.assetKey, assetKey)),
    );
    if (!row || file !== `w${row.width}.webp`) return null;
    return this.storage.open(photoKey(tenantId, RETURN_PHOTOS, assetKey, row.width));
  }

  private decide(
    ctx: TenantContextOf,
    id: string,
    status: 'approved' | 'rejected',
    note: string | null,
  ): Promise<AdminReturn> {
    return this.change(ctx, id, async (tx, { found }) => {
      if (found.status !== 'requested') {
        throw problems.invalidState('This return has already been answered.');
      }
      await this.set(tx, id, {
        status,
        decisionNote: note,
        decidedAt: new Date(),
        decidedByUserId: ctx.userId,
      });
      const action = status === 'approved' ? 'return.approve' : 'return.reject';
      await this.step(tx, ctx, found, action, status, note);
    });
  }

  private change(
    ctx: TenantContextOf,
    id: string,
    apply: (tx: TenantTx, locked: Locked) => Promise<void>,
  ): Promise<AdminReturn> {
    return this.tenantDb.run(ctx, async (tx) => {
      const byId = eq(returnRequest.id, id);
      const [before] = await tx.select().from(returnRequest).where(byId);
      if (!before) throw problems.returnNotFound();
      const [placed] = await tx
        .select()
        .from(order)
        .where(eq(order.id, before.orderId))
        .for('update');
      // Read after the lock: what a request we waited for committed is visible now.
      const [found] = await tx.select().from(returnRequest).where(byId);
      await apply(tx, { found: found!, placed: placed! });
      return this.detail(tx, id);
    });
  }

  private async set(tx: TenantTx, id: string, values: Partial<ReturnRow>): Promise<void> {
    await tx
      .update(returnRequest)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(returnRequest.id, id));
  }

  /** The order history, audit row and mail of one step. */
  private async step(
    tx: TenantTx,
    ctx: TenantContextOf,
    found: ReturnRow,
    action: string,
    step: ReturnMailStep,
    note: string | null,
    refundAmount: number | null = null,
  ): Promise<void> {
    await tx.insert(orderEvent).values({
      tenantId: ctx.tenantId,
      orderId: found.orderId,
      type: step === 'refund_sent' ? 'refunded' : 'note',
      actorUserId: ctx.userId,
      note: STEP_NOTES[step],
    });
    await this.audit(tx, ctx, action, 'return', found.id, {
      orderId: found.orderId,
      ...(refundAmount === null ? {} : { amount: refundAmount }),
    });
    await queueReturnMail(tx, ctx.tenantId, {
      orderId: found.orderId,
      returnId: found.id,
      step,
      note,
      refundAmount,
    });
  }

  private async audit(
    tx: TenantTx,
    ctx: TenantContextOf,
    action: string,
    entityType: string,
    entityId: string,
    data: Record<string, unknown>,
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

  private async maxRefund(tx: TenantTx, found: ReturnRow, placed: Locked['placed']) {
    const [paid] = await tx.select().from(payment).where(eq(payment.orderId, placed.id));
    if (paid?.status !== 'paid') return 0;
    const earlier = await tx
      .select({ amount: refund.amount, itemsAmount: returnRequest.itemsAmount })
      .from(refund)
      .leftJoin(returnRequest, eq(returnRequest.id, refund.returnId))
      .where(eq(refund.orderId, placed.id));
    return refundCap({
      paid: paid.amount,
      delivery: placed.deliveryAmount,
      itemsAmount: found.itemsAmount,
      earlier: earlier.map((r) => ({ amount: r.amount, itemsAmount: r.itemsAmount ?? 0 })),
    });
  }

  private async detail(tx: TenantTx, id: string): Promise<AdminReturn> {
    const [found] = await tx.select().from(returnRequest).where(eq(returnRequest.id, id));
    if (!found) throw problems.returnNotFound();
    const [placed] = await tx.select().from(order).where(eq(order.id, found.orderId));
    const [paid] = await tx.select().from(payment).where(eq(payment.orderId, found.orderId));
    const items = await tx
      .select({ item: returnItem, line: orderLine })
      .from(returnItem)
      .innerJoin(orderLine, eq(orderLine.id, returnItem.orderLineId))
      .where(eq(returnItem.returnId, id))
      .orderBy(asc(orderLine.position));
    const photos = await tx
      .select()
      .from(returnPhoto)
      .where(eq(returnPhoto.returnId, id))
      .orderBy(asc(returnPhoto.createdAt), asc(returnPhoto.id));
    const [owed] = await tx.select().from(refund).where(eq(refund.returnId, id));
    const money = (amount: number) => ({ amount, currency: placed!.currency });
    const decided = ['completed', 'rejected', 'cancelled'].includes(found.status);
    return {
      id: found.id,
      orderId: found.orderId,
      orderNumber: placed!.number,
      name: placed!.name,
      email: placed!.email,
      phone: placed!.phone,
      paymentMethod: paid!.method,
      paymentStatus: paid!.status,
      status: found.status,
      reason: found.reason,
      details: found.details,
      decisionNote: found.decisionNote,
      createdAt: found.createdAt.toISOString(),
      decidedAt: found.decidedAt?.toISOString() ?? null,
      receivedAt: found.receivedAt?.toISOString() ?? null,
      completedAt: found.completedAt?.toISOString() ?? null,
      items: items.map(({ item, line }) => ({
        id: item.id,
        productTitle: line.productTitle,
        variantLabel: line.variantLabel,
        sku: line.sku,
        quantity: item.quantity,
        disposition: item.disposition,
      })),
      photos: photos.map((p) => adminReturnPhotoPath(p.assetKey, p.width)),
      value: money(found.itemsAmount),
      maxRefund: money(decided ? 0 : await this.maxRefund(tx, found, placed!)),
      refund: owed
        ? {
            amount: money(owed.amount),
            paidAt: owed.paidAt?.toISOString() ?? null,
            reference: owed.paidReference,
          }
        : null,
    };
  }
}

const STEP_NOTES: Record<ReturnMailStep, string> = {
  requested: 'Return requested',
  approved: 'Return approved',
  rejected: 'Return declined',
  cancelled: 'Return cancelled',
  received: 'Returned items received',
  completed: 'Return finished',
  refund_sent: 'Return refund sent',
};

async function assertProduct(tx: TenantTx, productId: string): Promise<void> {
  const [row] = await tx.select({ id: product.id }).from(product).where(eq(product.id, productId));
  if (!row) throw problems.productNotFound();
}
