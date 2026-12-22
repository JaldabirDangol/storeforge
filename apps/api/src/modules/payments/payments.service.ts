import { Inject, Injectable, Logger } from '@nestjs/common';
import type {
  AdminOrderPayments,
  AdminPaymentAttempt,
  AdminPaymentListQuery,
  Page,
  PaymentSettings,
  PaymentSettingsUpdate,
  PaymentStart,
} from '@storeforge/contracts';
import {
  ONLINE_PAYMENT_METHODS,
  auditLog,
  createTenantDb,
  order,
  orderEvent,
  payment,
  paymentAttempt,
  tenantSettings,
  uuidv7,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, asc, desc, eq, inArray, isNotNull, lt, sql, type SQL } from 'drizzle-orm';
import type pg from 'pg';
import { z } from 'zod';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { buildPage, cursorCodec } from '../../platform/http/index.js';
import { queueNewOrderMail, queueOrderMail } from '../notifications/index.js';
import { LATE_PAYMENT_REASON, OrderCancellation, requestRefund } from '../orders/index.js';
import * as problems from './problems.js';
import { PaymentProviders, type CheckResult } from './providers.js';

/** Attempts one order may have. */
const MAX_ATTEMPTS = 10;
/** Orders and attempts one reconciliation of a store looks at. */
const BATCH = 50;
/** How long after an attempt expired an unanswered last check still holds back its order. */
const LAST_CHECK_MS = 24 * 60 * 60_000;

/**
 * How long after an attempt expired the worker keeps asking the provider about it once it is
 * closed. Money can still arrive on a closed attempt (a bank delay, a shopper who paid in another
 * tab); a payment found inside this window is recorded and a refund is owed when its order was
 * cancelled. After it, only a person re-checking the attempt can find a late payment. Closed
 * attempts are asked every five minutes for the first day, then hourly.
 */
export const LATE_PAYMENT_WINDOW_DAYS = 7;

const cursors = cursorCodec('admin.payments', z.uuid());

type Attempt = typeof paymentAttempt.$inferSelect;
type OrderRow = typeof order.$inferSelect;
type PaymentRow = typeof payment.$inferSelect;

/** The order's payment state after looking at an attempt. */
export interface Checked {
  orderId: string;
  state: 'paid' | 'pending' | 'failed';
}

/**
 * Online payments: starting one, asking the provider how it went, and giving up on orders that
 * were never paid. Every change to an order happens with its row locked, and asking twice
 * changes nothing the second time, so callbacks, the worker and staff can all ask at once.
 * No provider is called while a transaction is open.
 */
@Injectable()
export class PaymentsService {
  private readonly tenantDb: TenantDb;
  private readonly logger = new Logger('Payments');

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly providers: PaymentProviders,
    private readonly cancellation: OrderCancellation,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  /**
   * Sends the shopper to pay the order `where` finds. `storeOrigin` is where the provider sends
   * them back to.
   */
  async start(tenantId: string, where: SQL, storeOrigin: string): Promise<PaymentStart> {
    const found = await this.tenantDb.run({ tenantId }, async (tx) => {
      const [row] = await tx.select().from(order).where(where);
      if (!row) throw problems.orderNotFound();
      const [paid] = await tx.select().from(payment).where(eq(payment.orderId, row.id));
      const open = await tx
        .select()
        .from(paymentAttempt)
        .where(and(eq(paymentAttempt.orderId, row.id), eq(paymentAttempt.status, 'open')));
      return { row, paid: paid!, open };
    });
    const { row, paid } = found;
    if (paid.status === 'paid') return { type: 'paid' };
    const provider = this.providers.get(paid.method);
    if (!provider || !this.providers.canPay(row, paid)) throw problems.notPayable();

    // Before asking for money again, make sure an earlier try did not take it.
    for (const earlier of found.open) {
      if (!earlier.providerRef) continue;
      const result = await this.check(tenantId, earlier.id);
      if (result?.state === 'paid') return { type: 'paid' };
      const now = await this.attempt(tenantId, earlier.id);
      if (now?.status !== 'open') continue;
      if (now.providerStatus?.toLowerCase().match(/pending|ambiguous/)) {
        throw problems.paymentPending();
      }
      // A Khalti link that is still good is used again.
      if (now.redirectUrl && now.expiresAt.getTime() > Date.now() + 60_000) {
        return { type: 'redirect', url: now.redirectUrl };
      }
    }

    const id = uuidv7();
    await this.tenantDb.run({ tenantId }, async (tx) => {
      const locked = await this.lock(tx, row.id);
      if (!this.providers.canPay(locked.order, locked.payment)) throw problems.notPayable();
      const [used] = await tx
        .select({ count: sql<number>`count(*)`.mapWith(Number) })
        .from(paymentAttempt)
        .where(eq(paymentAttempt.orderId, row.id));
      if (used!.count >= MAX_ATTEMPTS) throw problems.tooManyAttempts();
      await tx.insert(paymentAttempt).values({
        tenantId,
        id,
        orderId: row.id,
        provider: provider.id,
        mode: provider.mode,
        amount: locked.payment.amount,
        currency: locked.payment.currency,
        expiresAt: new Date(Date.now() + 10 * 60_000),
      });
    });

    let started;
    try {
      started = await provider.start({
        attemptId: id,
        orderNumber: row.number,
        amount: paid.amount,
        returnUrl: `${storeOrigin}/api/v1/store/payments/${id}/return`,
        websiteUrl: storeOrigin,
      });
    } catch (err) {
      this.logger.warn({
        msg: 'payment could not be started',
        provider: provider.id,
        error: err instanceof Error ? err.message : 'unknown',
      });
      await this.update(tenantId, id, { status: 'closed', note: 'Could not be started' });
      throw problems.providerDown();
    }
    const { redirect } = started;
    await this.update(tenantId, id, {
      providerRef: started.providerRef,
      redirectUrl: redirect.type === 'redirect' ? redirect.url : null,
      expiresAt: started.expiresAt,
    });
    return redirect;
  }

  /**
   * Asks the provider about one attempt and applies the answer. Null when this store has no such
   * attempt. Safe to repeat.
   */
  async check(tenantId: string, attemptId: string): Promise<Checked | null> {
    const attempt = await this.attempt(tenantId, attemptId);
    if (!attempt) return null;
    if (attempt.status === 'completed') return { orderId: attempt.orderId, state: 'paid' };
    if (attempt.status === 'resolved') return this.settled(tenantId, attempt.orderId);

    if (!attempt.providerRef) {
      // Never reached the provider, or the answer was lost: after a while nothing will come.
      if (attempt.status === 'open' && attempt.expiresAt.getTime() < Date.now()) {
        await this.update(tenantId, attemptId, { status: 'closed', note: 'Never started' });
      }
      return { orderId: attempt.orderId, state: 'pending' };
    }
    const provider = this.providers.get(attempt.provider);
    if (!provider || provider.mode !== attempt.mode) {
      // Nobody can be asked: once it has expired, it is for a person, who can then release it.
      await this.update(tenantId, attemptId, {
        checkedAt: new Date(),
        note: `${attempt.provider} (${attempt.mode}) is not set up on the server`,
        ...(attempt.status === 'open' && attempt.expiresAt.getTime() < Date.now()
          ? { status: 'review' as const }
          : {}),
      });
      return { orderId: attempt.orderId, state: 'pending' };
    }
    const result = await provider.check({
      providerRef: attempt.providerRef,
      amount: attempt.amount,
    });
    return this.tenantDb.run({ tenantId }, (tx) => this.apply(tx, tenantId, attemptId, result));
  }

  /**
   * The worker's round for one store: ask about every attempt still open, then cancel the orders
   * whose time to pay ran out, which returns their stock.
   */
  async reconcile(tenantId: string): Promise<{ checked: number; cancelled: number }> {
    const due = await this.tenantDb.run({ tenantId }, (tx) =>
      tx
        .select({ id: paymentAttempt.id })
        .from(paymentAttempt)
        .where(
          and(
            eq(paymentAttempt.status, 'open'),
            // Every minute while young; hourly after a day.
            sql`(${paymentAttempt.checkedAt} is null or ${paymentAttempt.checkedAt} <
              now() - case when ${paymentAttempt.createdAt} > now() - interval '1 day'
                then interval '50 seconds' else interval '1 hour' end)`,
          ),
        )
        .orderBy(sql`${paymentAttempt.checkedAt} asc nulls first`)
        .limit(BATCH),
    );
    const late = await this.tenantDb.run({ tenantId }, (tx) =>
      tx
        .select({ id: paymentAttempt.id })
        .from(paymentAttempt)
        .where(
          and(
            eq(paymentAttempt.status, 'closed'),
            isNotNull(paymentAttempt.providerRef),
            sql`${paymentAttempt.expiresAt} > now() - make_interval(days => ${LATE_PAYMENT_WINDOW_DAYS})`,
            // Every five minutes for a day after it expired; hourly after that.
            sql`(${paymentAttempt.checkedAt} is null or ${paymentAttempt.checkedAt} <
              now() - case when ${paymentAttempt.expiresAt} > now() - interval '1 day'
                then interval '4 minutes' else interval '1 hour' end)`,
          ),
        )
        .orderBy(sql`${paymentAttempt.checkedAt} asc nulls first`)
        .limit(BATCH),
    );
    for (const { id } of [...due, ...late]) {
      try {
        await this.check(tenantId, id);
      } catch (err) {
        this.logger.error({
          msg: 'payment check failed',
          attemptId: id,
          error: err instanceof Error ? err.message : 'unknown',
        });
      }
    }

    const before = new Date(Date.now() - this.providers.holdMinutes * 60_000);
    const overdue = await this.tenantDb.run({ tenantId }, (tx) =>
      tx
        .select({ id: order.id })
        .from(order)
        .innerJoin(payment, eq(payment.orderId, order.id))
        .where(this.unpaidSince(before))
        .orderBy(asc(order.createdAt))
        .limit(BATCH),
    );
    let cancelled = 0;
    for (const { id } of overdue) {
      try {
        if (!(await this.lastCheck(tenantId, id))) continue;
        if (await this.expire(tenantId, id, before)) cancelled += 1;
      } catch (err) {
        this.logger.error({
          msg: 'order expiry failed',
          orderId: id,
          error: err instanceof Error ? err.message : 'unknown',
        });
      }
    }
    return { checked: due.length + late.length, cancelled };
  }

  /** Staff asking now. Another store's attempt is a 404. */
  async checkForStaff(ctx: TenantContextOf, attemptId: string): Promise<AdminPaymentAttempt> {
    if (!(await this.check(ctx.tenantId, attemptId))) throw problems.paymentNotFound();
    const [row] = await this.tenantDb.run(ctx, (tx) =>
      this.attempts(tx, eq(paymentAttempt.id, attemptId), 1),
    );
    return row!;
  }

  /**
   * Staff have dealt with an attempt that needed a person (checked with the provider, sent the
   * money back there, or found nothing to do). It is not asked about again, and no longer holds
   * the order or blocks account deletion.
   */
  async resolve(
    ctx: TenantContextOf,
    attemptId: string,
    note: string,
  ): Promise<AdminPaymentAttempt> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [ref] = await tx
        .select({ orderId: paymentAttempt.orderId })
        .from(paymentAttempt)
        .where(eq(paymentAttempt.id, attemptId));
      if (!ref) throw problems.paymentNotFound();
      await this.lock(tx, ref.orderId);
      const [attempt] = await tx
        .select()
        .from(paymentAttempt)
        .where(eq(paymentAttempt.id, attemptId));
      if (attempt!.status !== 'review') throw problems.notInReview();
      await tx
        .update(paymentAttempt)
        .set({
          status: 'resolved',
          note: `${attempt!.note ?? ''} Resolved: ${note}`.trim(),
          updatedAt: new Date(),
        })
        .where(eq(paymentAttempt.id, attemptId));
      await tx.insert(auditLog).values({
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'payment.resolve',
        entityType: 'order',
        entityId: ref.orderId,
        data: { attemptId, note },
      });
      const [row] = await this.attempts(tx, eq(paymentAttempt.id, attemptId), 1);
      return row!;
    });
  }

  list(ctx: TenantContextOf, query: AdminPaymentListQuery): Promise<Page<AdminPaymentAttempt>> {
    const after = cursors.decode(query.cursor);
    return this.tenantDb.run(ctx, async (tx) => {
      // Ids are time ordered, so they are the whole keyset.
      const rows = await this.attempts(
        tx,
        and(
          after === undefined ? undefined : lt(paymentAttempt.id, after),
          query.status && eq(paymentAttempt.status, query.status),
        ),
        query.limit + 1,
      );
      return buildPage(rows, query.limit, (r) => r.id, cursors);
    });
  }

  attemptsOfOrder(tx: TenantTx, orderId: string): Promise<AdminOrderPayments['attempts']> {
    return this.attempts(tx, eq(paymentAttempt.orderId, orderId), MAX_ATTEMPTS);
  }

  async settings(ctx: TenantContextOf): Promise<PaymentSettings> {
    const [row] = await this.tenantDb.run(ctx, (tx) =>
      tx.select({ enabled: tenantSettings.onlinePaymentMethods }).from(tenantSettings),
    );
    return this.describe(row?.enabled ?? []);
  }

  async saveSettings(ctx: TenantContextOf, input: PaymentSettingsUpdate): Promise<PaymentSettings> {
    const enabled = ONLINE_PAYMENT_METHODS.filter((m) => input.enabled.includes(m));
    if (enabled.some((m) => !this.providers.get(m))) throw problems.providerNotConfigured();
    await this.tenantDb.run(ctx, async (tx) => {
      const [current] = await tx.select().from(tenantSettings).for('update');
      if (!current) throw problems.paymentNotFound();
      if (
        enabled.length === 0 &&
        !current.codEnabled &&
        !current.bankTransferInstructions?.trim()
      ) {
        throw problems.noPaymentMethod();
      }
      await tx
        .update(tenantSettings)
        .set({ onlinePaymentMethods: enabled, version: current.version + 1 })
        .where(eq(tenantSettings.tenantId, ctx.tenantId));
      await tx.insert(auditLog).values({
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'settings.payments',
        entityType: 'tenant_settings',
        entityId: ctx.tenantId,
        data: { enabled },
      });
    });
    return this.describe(enabled);
  }

  private describe(enabled: readonly string[]): PaymentSettings {
    return {
      providers: [
        ...ONLINE_PAYMENT_METHODS.map((id) => {
          const provider = this.providers.get(id);
          return {
            provider: id,
            available: provider !== undefined,
            mode: provider?.mode ?? null,
            enabled: enabled.includes(id),
            note: provider ? null : 'Not set up on the server.',
          };
        }),
        {
          provider: 'fonepay' as const,
          available: false,
          mode: null,
          enabled: false,
          note: 'Not supported: Fonepay publishes no integration documentation.',
        },
      ],
    };
  }

  private async apply(
    tx: TenantTx,
    tenantId: string,
    attemptId: string,
    result: CheckResult,
  ): Promise<Checked> {
    const [ref] = await tx
      .select({ orderId: paymentAttempt.orderId })
      .from(paymentAttempt)
      .where(eq(paymentAttempt.id, attemptId));
    const locked = await this.lock(tx, ref!.orderId);
    // Read after the lock: what a request we waited for committed is visible now.
    const [attempt] = await tx
      .select()
      .from(paymentAttempt)
      .where(eq(paymentAttempt.id, attemptId));
    const orderId = attempt!.orderId;
    if (attempt!.status === 'completed') return { orderId, state: 'paid' };
    // Resolved by staff while the provider was being asked.
    if (attempt!.status === 'resolved') {
      return { orderId, state: locked.payment.status === 'paid' ? 'paid' : 'failed' };
    }

    const set = (values: Partial<Attempt>) =>
      tx
        .update(paymentAttempt)
        .set({
          checkedAt: new Date(),
          providerStatus: result.status ?? attempt!.providerStatus,
          ...values,
          updatedAt: new Date(),
        })
        .where(eq(paymentAttempt.id, attemptId));
    /** An attempt a person has to look at stays one until it is paid. */
    const keep = (status: Attempt['status']) =>
      attempt!.status === 'review'
        ? 'review'
        : // Nothing reopens an attempt of a cancelled order: it is only watched for late money.
          attempt!.status === 'closed' && locked.order.status === 'cancelled'
          ? 'closed'
          : status;

    switch (result.outcome) {
      case 'paid': {
        const { transactionId } = result;
        if (result.amount !== attempt!.amount || locked.payment.amount !== attempt!.amount) {
          await set({
            status: 'review',
            transactionId,
            note: `The provider reports ${result.amount ?? 'no'} paisa, not ${attempt!.amount}. Not accepted.`,
          });
          return { orderId, state: 'pending' };
        }
        if (locked.payment.status === 'paid') {
          await set({
            status: 'review',
            transactionId,
            note: 'A second payment for a paid order. Refund it from the provider’s dashboard.',
          });
          return { orderId, state: 'paid' };
        }
        const late = locked.order.status === 'cancelled';
        await set({
          status: 'completed',
          transactionId,
          note: late ? 'Paid after the order was cancelled: a refund is owed.' : null,
        });
        await this.markPaid(tx, tenantId, locked, attempt!, transactionId, late);
        return { orderId, state: 'paid' };
      }
      case 'failed':
        await set({ status: keep('closed') });
        return { orderId, state: 'failed' };
      case 'unpaid': {
        const over = attempt!.expiresAt.getTime() < Date.now();
        await set({ status: keep(over ? 'closed' : 'open') });
        return { orderId, state: over ? 'failed' : 'pending' };
      }
      case 'refunded':
        await set({ status: 'review', note: 'The provider reports this payment as refunded.' });
        return { orderId, state: 'pending' };
      case 'held':
        await set({ status: keep('open') });
        return { orderId, state: 'pending' };
      case 'unknown':
        await set({});
        return { orderId, state: 'pending' };
    }
  }

  private async markPaid(
    tx: TenantTx,
    tenantId: string,
    locked: { order: OrderRow; payment: PaymentRow },
    attempt: Attempt,
    transactionId: string | null,
    late: boolean,
  ): Promise<void> {
    const orderId = locked.order.id;
    const now = new Date();
    await tx
      .update(payment)
      .set({ status: 'paid', reference: transactionId, confirmedAt: now, updatedAt: now })
      .where(eq(payment.orderId, orderId));
    await tx.insert(orderEvent).values({ tenantId, orderId, type: 'payment_confirmed' });
    await tx.insert(auditLog).values({
      tenantId,
      actorUserId: null,
      action: 'payment.verified',
      entityType: 'order',
      entityId: orderId,
      data: { provider: attempt.provider, amount: attempt.amount, transactionId },
    });
    if (late) {
      await requestRefund(tx, {
        tenantId,
        orderId,
        amount: attempt.amount,
        actorUserId: null,
        reason: LATE_PAYMENT_REASON,
      });
      return;
    }
    await queueOrderMail(tx, tenantId, orderId, 'order-payment-confirmed');
    // The store hears of an online order only once it is paid for.
    await queueNewOrderMail(tx, tenantId, orderId);
  }

  /** Unpaid online orders placed before `before` with no attempt that could still take money. */
  private unpaidSince(before: Date) {
    return and(
      eq(order.status, 'pending'),
      eq(payment.status, 'pending'),
      inArray(payment.method, [...ONLINE_PAYMENT_METHODS]),
      lt(order.createdAt, before),
      sql`not exists (select 1 from ${paymentAttempt} a
        where a.tenant_id = ${order.tenantId} and a.order_id = ${order.id}
          and a.status in ('open', 'review'))`,
    );
  }

  /**
   * Before an order is given up: its closed attempts are asked about once more, as money can
   * arrive after the provider first knew nothing of it. False while the order must be kept.
   */
  private async lastCheck(tenantId: string, orderId: string): Promise<boolean> {
    const closed = await this.tenantDb.run({ tenantId }, (tx) =>
      tx
        .select()
        .from(paymentAttempt)
        .where(and(eq(paymentAttempt.orderId, orderId), eq(paymentAttempt.status, 'closed'))),
    );
    let giveUp = true;
    for (const attempt of closed) {
      const provider = this.providers.get(attempt.provider);
      if (!attempt.providerRef || !provider || provider.mode !== attempt.mode) continue;
      const result = await provider.check({
        providerRef: attempt.providerRef,
        amount: attempt.amount,
      });
      await this.tenantDb.run({ tenantId }, (tx) => this.apply(tx, tenantId, attempt.id, result));
      if (result.outcome !== 'unknown') continue;
      giveUp = false;
      if (attempt.expiresAt.getTime() < Date.now() - LAST_CHECK_MS) {
        await this.update(tenantId, attempt.id, {
          status: 'review',
          note: 'No answer about this payment. Check it with the provider.',
        });
      }
    }
    return giveUp;
  }

  private async expire(tenantId: string, orderId: string, before: Date): Promise<boolean> {
    return this.tenantDb.run({ tenantId }, async (tx) => {
      await this.lock(tx, orderId);
      // Looked at again under the lock: it may have been paid or cancelled meanwhile.
      const [still] = await tx
        .select({ id: order.id })
        .from(order)
        .innerJoin(payment, eq(payment.orderId, order.id))
        .where(and(eq(order.id, orderId), this.unpaidSince(before)));
      if (!still) return false;
      await this.cancellation.apply(tx, tenantId, orderId, null);
      await tx.insert(orderEvent).values({
        tenantId,
        orderId,
        type: 'cancelled',
        note: 'Not paid in time',
      });
      await tx.insert(auditLog).values({
        tenantId,
        actorUserId: null,
        action: 'order.cancel',
        entityType: 'order',
        entityId: orderId,
        data: { by: 'payment_expiry' },
      });
      await queueOrderMail(tx, tenantId, orderId, 'order-cancelled');
      return true;
    });
  }

  private async settled(tenantId: string, orderId: string): Promise<Checked> {
    const [row] = await this.tenantDb.run({ tenantId }, (tx) =>
      tx.select({ status: payment.status }).from(payment).where(eq(payment.orderId, orderId)),
    );
    return { orderId, state: row?.status === 'paid' ? 'paid' : 'failed' };
  }

  private async lock(tx: TenantTx, orderId: string) {
    const [row] = await tx.select().from(order).where(eq(order.id, orderId)).for('update');
    if (!row) throw problems.orderNotFound();
    const [paid] = await tx.select().from(payment).where(eq(payment.orderId, orderId));
    return { order: row, payment: paid! };
  }

  private async attempt(tenantId: string, id: string): Promise<Attempt | undefined> {
    const [row] = await this.tenantDb.run({ tenantId }, (tx) =>
      tx.select().from(paymentAttempt).where(eq(paymentAttempt.id, id)),
    );
    return row;
  }

  private async update(tenantId: string, id: string, values: Partial<Attempt>): Promise<void> {
    await this.tenantDb.run({ tenantId }, (tx) =>
      tx
        .update(paymentAttempt)
        .set({ ...values, updatedAt: new Date() })
        .where(eq(paymentAttempt.id, id)),
    );
  }

  private async attempts(
    tx: TenantTx,
    where: SQL | undefined,
    limit: number,
  ): Promise<AdminPaymentAttempt[]> {
    const rows = await tx
      .select({ a: paymentAttempt, number: order.number })
      .from(paymentAttempt)
      .innerJoin(order, eq(order.id, paymentAttempt.orderId))
      .where(where)
      .orderBy(desc(paymentAttempt.id))
      .limit(limit);
    return rows.map(({ a, number }) => ({
      id: a.id,
      orderId: a.orderId,
      orderNumber: number,
      provider: a.provider,
      mode: a.mode,
      status: a.status,
      providerStatus: a.providerStatus,
      providerRef: a.providerRef,
      transactionId: a.transactionId,
      amount: { amount: a.amount, currency: a.currency },
      note: a.note,
      createdAt: a.createdAt.toISOString(),
      checkedAt: a.checkedAt?.toISOString() ?? null,
    }));
  }
}
