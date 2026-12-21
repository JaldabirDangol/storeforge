import { Inject, Injectable } from '@nestjs/common';
import type {
  AdminOrderPayments,
  RefundCreateRequest,
  RefundSendRequest,
} from '@storeforge/contracts';
import {
  auditLog,
  createTenantDb,
  order,
  orderEvent,
  payment,
  paymentAttempt,
  refund,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, asc, eq } from 'drizzle-orm';
import type pg from 'pg';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { queueReturnMail } from '../notifications/index.js';
import { refundableAmount, requestRefund, type RefundInput } from '../orders/index.js';
import { PaymentsService } from './payments.service.js';
import * as problems from './problems.js';
import { PaymentProviders } from './providers.js';

/**
 * Refunds, for this module's own routes and for other modules (returns).
 *
 * - `request(tx, ...)` records money owed, inside the caller's transaction. It never exceeds
 *   what was paid. Nothing is sent.
 * - `send(ctx, refundId)` asks the provider's API to send it (Khalti only), outside any
 *   transaction of the caller.
 * - Otherwise staff send the money themselves and record it
 *   (`POST /admin/orders/{id}/refund/paid`).
 */
@Injectable()
export class RefundService {
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly providers: PaymentProviders,
    private readonly payments: PaymentsService,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  /** Records a refund owed, inside the caller's transaction. Returns its id. */
  request(tx: TenantTx, input: RefundInput): Promise<string> {
    return requestRefund(tx, input);
  }

  /** What one order's payment attempts and refunds look like to staff. */
  ofOrder(ctx: TenantContextOf, orderId: string): Promise<AdminOrderPayments> {
    return this.tenantDb.run(ctx, (tx) => this.view(tx, orderId));
  }

  create(
    ctx: TenantContextOf,
    orderId: string,
    input: RefundCreateRequest,
  ): Promise<AdminOrderPayments> {
    return this.tenantDb.run(ctx, async (tx) => {
      const id = await this.request(tx, {
        tenantId: ctx.tenantId,
        orderId,
        amount: input.amount,
        actorUserId: ctx.userId,
        reason: input.reason ?? null,
      });
      await tx.insert(auditLog).values({
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'refund.request',
        entityType: 'order',
        entityId: orderId,
        data: { refundId: id, amount: input.amount },
      });
      return this.view(tx, orderId);
    });
  }

  /**
   * Sends one refund through the provider. The row is marked before the call, so it is never
   * sent twice; a call with no clear answer leaves it `unknown`, for a person to check.
   */
  async send(
    ctx: TenantContextOf,
    orderId: string,
    refundId: string,
    input: RefundSendRequest,
  ): Promise<AdminOrderPayments> {
    const claim = await this.tenantDb.run(ctx, async (tx) => {
      const [locked] = await tx.select().from(order).where(eq(order.id, orderId)).for('update');
      if (!locked) throw problems.orderNotFound();
      const [row] = await tx
        .select()
        .from(refund)
        .where(and(eq(refund.id, refundId), eq(refund.orderId, orderId)));
      if (!row) throw problems.refundNotFound();
      if (row.paidAt) throw problems.refundNotSendable('It has already been paid.');
      if (row.providerState === 'sending' || row.providerState === 'unknown') {
        throw problems.refundNotSendable(
          'It may already have been sent. Check the provider’s dashboard, then record it.',
        );
      }
      const taken = await this.takenBy(tx, orderId);
      if (!taken) {
        throw problems.refundNotSendable('Send the money yourself, then record it here.');
      }
      await tx
        .update(refund)
        .set({ providerState: 'sending', providerSentAt: new Date(), providerMessage: null })
        .where(eq(refund.id, refundId));
      return { row, ...taken };
    });

    const result = await claim.send({
      transactionId: claim.transactionId,
      amount: claim.row.amount,
      full: claim.row.amount === claim.paidAmount,
      mobile: input.mobile,
    });

    return this.tenantDb.run(ctx, async (tx) => {
      const done = result.outcome === 'refunded';
      await tx
        .update(refund)
        .set({
          providerState:
            result.outcome === 'refunded'
              ? null
              : result.outcome === 'failed'
                ? 'failed'
                : 'unknown',
          providerMessage: result.message,
          ...(done
            ? {
                paidAt: new Date(),
                paidReference: `${claim.provider}:${claim.transactionId}`,
                paidByUserId: ctx.userId,
              }
            : {}),
        })
        .where(eq(refund.id, refundId));
      if (done) {
        const { returnId } = claim.row;
        await tx.insert(orderEvent).values({
          tenantId: ctx.tenantId,
          orderId,
          type: 'refunded',
          actorUserId: ctx.userId,
          note: returnId ? 'Return refund sent' : null,
        });
        // A return's shopper is told, as when staff record the refund by hand.
        if (returnId) {
          await queueReturnMail(tx, ctx.tenantId, {
            orderId,
            returnId,
            step: 'refund_sent',
            note: null,
            refundAmount: claim.row.amount,
          });
        }
      }
      await tx.insert(auditLog).values({
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'refund.send',
        entityType: 'order',
        entityId: orderId,
        data: { refundId, amount: claim.row.amount, outcome: result.outcome },
      });
      return this.view(tx, orderId);
    });
  }

  /** The provider and transaction a refund of this order can be sent through, if any. */
  private async takenBy(tx: TenantTx, orderId: string) {
    const [taken] = await tx
      .select()
      .from(paymentAttempt)
      .where(and(eq(paymentAttempt.orderId, orderId), eq(paymentAttempt.status, 'completed')));
    const provider = taken && this.providers.get(taken.provider);
    const send = provider?.refund?.bind(provider);
    if (!taken?.transactionId || !send || provider?.mode !== taken.mode) return null;
    return {
      send,
      provider: taken.provider,
      transactionId: taken.transactionId,
      paidAmount: taken.amount,
    };
  }

  private async view(tx: TenantTx, orderId: string): Promise<AdminOrderPayments> {
    const [row] = await tx
      .select({ currency: order.currency })
      .from(order)
      .innerJoin(payment, eq(payment.orderId, order.id))
      .where(eq(order.id, orderId));
    if (!row) throw problems.orderNotFound();
    const money = (amount: number) => ({ amount, currency: row.currency });
    const sendable = (await this.takenBy(tx, orderId)) !== null;
    const refunds = await tx
      .select()
      .from(refund)
      .where(eq(refund.orderId, orderId))
      .orderBy(asc(refund.createdAt), asc(refund.id));
    return {
      attempts: await this.payments.attemptsOfOrder(tx, orderId),
      refunds: refunds.map((r) => ({
        id: r.id,
        amount: money(r.amount),
        reason: r.reason,
        createdAt: r.createdAt.toISOString(),
        paidAt: r.paidAt?.toISOString() ?? null,
        reference: r.paidReference,
        providerState: r.providerState,
        providerMessage: r.providerMessage,
        canSend:
          sendable && !r.paidAt && (r.providerState === null || r.providerState === 'failed'),
      })),
      refundable: money(await refundableAmount(tx, orderId)),
    };
  }
}
