import { Inject, Injectable } from '@nestjs/common';
import type {
  AdminOrder,
  AdminOrderListQuery,
  AdminOrderSummary,
  ConfirmPaymentRequest,
  OrderInvoice,
  Page,
  ShipmentDetails,
} from '@storeforge/contracts';
import {
  ONLINE_PAYMENT_METHODS,
  auditLog,
  createTenantDb,
  fulfillment,
  order,
  orderEvent,
  orderLine,
  payment,
  refund,
  returnRequest,
  tenantSettings,
  type OrderEventType,
  type OrderMailKind,
  type OrderSms,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, asc, desc, eq, ilike, inArray, isNull, lt, or, sql, type SQL } from 'drizzle-orm';
import type pg from 'pg';
import { z } from 'zod';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { APP_CONFIG, type AppConfig } from '../../platform/config/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { buildPage, cursorCodec } from '../../platform/http/index.js';
import { queueOrderMail, queueOrderPush, queueOrderSms } from '../notifications/index.js';
import { SettingsService, type LogoAsset } from '../settings/index.js';
import { OrderCancellation } from './cancellation.js';
import { orderDiscounts } from '../discounts/index.js';
import * as problems from './problems.js';

// Numbers are unique per store and only grow, so they are the whole keyset.
const cursors = cursorCodec('admin.orders', z.int32());

type OrderRow = typeof order.$inferSelect;
type PaymentRow = typeof payment.$inferSelect;
type ShipmentRow = typeof fulfillment.$inferSelect;

interface Locked {
  row: OrderRow;
  paid: PaymentRow;
  shipment: ShipmentRow | undefined;
}

/**
 * Staff work on placed orders. Every change locks the order row first, so two requests on one
 * order run one after the other and the second sees what the first did; the change, its history
 * event, its audit row and the shopper's mail about it are one transaction.
 */
/** The order changes that are also worth a text message. */
const SMS_EVENTS: Partial<Record<OrderMailKind, OrderSms['event']>> = {
  'order-confirmed': 'confirmed',
  'order-shipped': 'shipped',
  'order-delivered': 'delivered',
  'order-cancelled': 'cancelled',
};

@Injectable()
export class OrdersService {
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly cancellation: OrderCancellation,
    private readonly settings: SettingsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  async list(ctx: TenantContextOf, query: AdminOrderListQuery): Promise<Page<AdminOrderSummary>> {
    const after = cursors.decode(query.cursor);
    const rows = await this.tenantDb.run(ctx, async (tx) => {
      const filters: (SQL | undefined)[] = [
        after === undefined ? undefined : lt(order.number, after),
        query.status && eq(order.status, query.status),
        query.paymentMethod && eq(payment.method, query.paymentMethod),
        query.paymentStatus && eq(payment.status, query.paymentStatus),
        query.q === undefined ? undefined : search(query.q),
      ];
      if (query.fulfillment === 'to_ship') {
        filters.push(isNull(fulfillment.id), inArray(order.status, ['pending', 'confirmed']));
      } else if (query.fulfillment) {
        filters.push(
          eq(fulfillment.status, query.fulfillment),
          sql`${order.status} <> 'cancelled'`,
        );
      }
      if (query.from || query.to) {
        const [settings] = await tx
          .select({ timezone: tenantSettings.timezone })
          .from(tenantSettings);
        const zone = settings?.timezone ?? 'Asia/Kathmandu';
        if (query.from) {
          filters.push(
            sql`${order.createdAt} >= (${query.from}::date)::timestamp at time zone ${zone}`,
          );
        }
        if (query.to) {
          filters.push(
            sql`${order.createdAt} < (${query.to}::date + 1)::timestamp at time zone ${zone}`,
          );
        }
      }
      return tx
        .select({ row: order, paid: payment, shipped: fulfillment.status })
        .from(order)
        .innerJoin(payment, eq(payment.orderId, order.id))
        .leftJoin(fulfillment, eq(fulfillment.orderId, order.id))
        .where(and(...filters))
        .orderBy(desc(order.number))
        .limit(query.limit + 1);
    });
    const page = buildPage(rows, query.limit, (r) => r.row.number, cursors);
    return {
      page: page.page,
      data: page.data.map(({ row, paid, shipped }) => ({
        id: row.id,
        number: row.number,
        createdAt: row.createdAt.toISOString(),
        name: row.name,
        phone: row.phone,
        status: row.status,
        fulfillmentStatus: shipped,
        paymentMethod: paid.method,
        paymentStatus: paid.status,
        total: { amount: row.total, currency: row.currency },
      })),
    };
  }

  get(ctx: TenantContextOf, id: string): Promise<AdminOrder> {
    return this.tenantDb.run(ctx, (tx) => this.detail(tx, id));
  }

  /**
   * The invoice for one order: the store's details and the order's own snapshot, read in one
   * transaction so the two agree. Another store's order is a 404 like every other route.
   */
  invoice(ctx: TenantContextOf, id: string): Promise<OrderInvoice> {
    return this.tenantDb.run(ctx, async (tx) => {
      const o = await this.detail(tx, id);
      const store = await this.settings.invoiceStore(tx);
      const logo = store.logo;
      return {
        store: {
          name: store.name,
          email: store.email,
          phone: store.phone,
          logoUrl: !logo ? null : 'url' in logo ? logo.url : invoiceLogoPath(logo.asset),
        },
        timezone: store.timezone,
        number: o.number,
        placedAt: o.createdAt,
        status: o.status,
        customer: {
          name: o.name,
          email: o.email,
          phone: o.phone,
          province: o.province,
          district: o.district,
          municipality: o.municipality,
          street: o.street,
          landmark: o.landmark,
        },
        lines: o.lines,
        subtotal: o.subtotal,
        discount: o.discount,
        discounts: o.discounts,
        delivery: o.delivery,
        total: o.total,
        payment: {
          method: o.payment.method,
          status: o.payment.status,
          reference: o.payment.reference,
          confirmedAt: o.payment.confirmedAt,
        },
        refund: o.refund ? { amount: o.refund.amount, paidAt: o.refund.paidAt } : null,
      };
    });
  }

  /** The store's current uploaded logo for the invoice, if `asset` names it. */
  invoiceLogo(ctx: TenantContextOf, asset: LogoAsset) {
    return this.settings.openLogo(ctx.tenantId, asset);
  }

  confirm(ctx: TenantContextOf, id: string): Promise<AdminOrder> {
    return this.change(ctx, id, async (tx, { row, paid }) => {
      if (row.status !== 'pending') {
        throw problems.invalidState('Only a pending order can be confirmed.');
      }
      if (isOnline(paid.method) && paid.status !== 'paid') {
        throw problems.invalidState('The online payment for this order has not arrived.');
      }
      await this.setStatus(tx, id, 'confirmed');
      await this.record(tx, ctx, id, 'order.confirm', 'confirmed');
      await this.notify(tx, ctx, id, 'order-confirmed');
    });
  }

  ship(ctx: TenantContextOf, id: string, input: ShipmentDetails): Promise<AdminOrder> {
    return this.change(ctx, id, async (tx, { row, shipment }) => {
      if (row.status !== 'confirmed' || shipment) {
        throw problems.invalidState('Only a confirmed order that has not shipped can be shipped.');
      }
      const details = {
        courier: input.courier ?? null,
        trackingNumber: input.trackingNumber ?? null,
      };
      await tx.insert(fulfillment).values({ tenantId: ctx.tenantId, orderId: id, ...details });
      await this.record(tx, ctx, id, 'order.ship', 'shipped', { data: details });
      await this.notify(tx, ctx, id, 'order-shipped');
    });
  }

  /** Corrects the courier or tracking number; only the fields sent change. */
  updateShipment(ctx: TenantContextOf, id: string, input: ShipmentDetails): Promise<AdminOrder> {
    return this.change(ctx, id, async (tx, { row, shipment }) => {
      if (!shipment || row.status === 'cancelled') {
        throw problems.invalidState('This order has no shipment to change.');
      }
      const details = {
        courier: input.courier === undefined ? shipment.courier : input.courier,
        trackingNumber:
          input.trackingNumber === undefined ? shipment.trackingNumber : input.trackingNumber,
      };
      await tx
        .update(fulfillment)
        .set({ ...details, updatedAt: new Date() })
        .where(eq(fulfillment.orderId, id));
      await this.record(tx, ctx, id, 'order.tracking', 'tracking_updated', { data: details });
      // A save that changes nothing tells the shopper nothing.
      if (
        details.courier !== shipment.courier ||
        details.trackingNumber !== shipment.trackingNumber
      ) {
        await this.notify(tx, ctx, id, 'order-tracking-updated');
      }
    });
  }

  deliver(ctx: TenantContextOf, id: string): Promise<AdminOrder> {
    return this.change(ctx, id, async (tx, { row, shipment }) => {
      if (row.status !== 'confirmed' || shipment?.status !== 'out_for_delivery') {
        throw problems.invalidState('Only an order out for delivery can be marked delivered.');
      }
      const now = new Date();
      await tx
        .update(fulfillment)
        .set({ status: 'delivered', deliveredAt: now, updatedAt: now })
        .where(eq(fulfillment.orderId, id));
      await this.setStatus(tx, id, 'fulfilled');
      await this.record(tx, ctx, id, 'order.deliver', 'delivered');
      await this.notify(tx, ctx, id, 'order-delivered');
    });
  }

  /**
   * Cancels an order that was not delivered: the stock returns, the discount use is given back and
   * a paid order gets a refund record. The row lock and the status check make this happen once.
   */
  cancel(ctx: TenantContextOf, id: string, reason: string | undefined): Promise<AdminOrder> {
    return this.change(ctx, id, async (tx, { row }) => {
      if (row.status !== 'pending' && row.status !== 'confirmed') {
        throw problems.invalidState('A delivered or cancelled order cannot be cancelled.');
      }
      await this.cancellation.apply(tx, ctx.tenantId, id, ctx.userId);
      await this.record(tx, ctx, id, 'order.cancel', 'cancelled', { note: reason });
      // The reason is written for staff and stays out of the shopper's mail.
      await this.notify(tx, ctx, id, 'order-cancelled');
    });
  }

  /** Marks a bank transfer or cash on delivery payment as received. */
  confirmPayment(
    ctx: TenantContextOf,
    id: string,
    input: ConfirmPaymentRequest,
  ): Promise<AdminOrder> {
    return this.change(ctx, id, async (tx, { row, paid }) => {
      if (row.status === 'cancelled' || paid.status === 'paid') {
        throw problems.invalidState('This order is cancelled or already paid.');
      }
      if (isOnline(paid.method)) {
        throw problems.invalidState('An online payment is confirmed only by its provider.');
      }
      if (paid.method === 'bank_transfer' && !input.reference) throw problems.referenceRequired();
      const now = new Date();
      await tx
        .update(payment)
        .set({
          status: 'paid',
          reference: input.reference ?? null,
          confirmedByUserId: ctx.userId,
          confirmedAt: now,
          updatedAt: now,
        })
        .where(eq(payment.orderId, id));
      await this.record(tx, ctx, id, 'payment.confirm', 'payment_confirmed', {
        data: { method: paid.method, amount: paid.amount, reference: input.reference ?? null },
      });
      await this.notify(tx, ctx, id, 'order-payment-confirmed');
    });
  }

  /** Records that the refunds still owed on an order were sent back some other way. */
  payRefund(ctx: TenantContextOf, id: string, reference: string | undefined): Promise<AdminOrder> {
    return this.change(ctx, id, async (tx) => {
      const settled = await tx
        .update(refund)
        .set({
          paidAt: new Date(),
          paidReference: reference ?? null,
          paidByUserId: ctx.userId,
          providerState: null,
        })
        .where(
          and(
            eq(refund.orderId, id),
            // Refunds of returns are recorded on the return.
            isNull(refund.returnId),
            isNull(refund.paidAt),
            // Not one the provider is being asked about this minute.
            sql`(${refund.providerState} is distinct from 'sending'
              or ${refund.providerSentAt} < now() - interval '5 minutes')`,
          ),
        )
        .returning({ amount: refund.amount });
      if (settled.length === 0) throw problems.invalidState('This order has no refund to pay.');
      const amount = settled.reduce((sum, r) => sum + r.amount, 0);
      await this.record(tx, ctx, id, 'refund.paid', 'refunded', {
        data: { amount, reference: reference ?? null },
      });
    });
  }

  addNote(ctx: TenantContextOf, id: string, note: string): Promise<AdminOrder> {
    return this.change(ctx, id, (tx) =>
      // The note's text stays out of the audit log: it may hold personal data.
      this.record(tx, ctx, id, 'order.note', 'note', { note }),
    );
  }

  /** Locks the order, applies `apply` and returns the order as it now is. */
  private change(
    ctx: TenantContextOf,
    id: string,
    apply: (tx: TenantTx, locked: Locked) => Promise<void>,
  ): Promise<AdminOrder> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [row] = await tx.select().from(order).where(eq(order.id, id)).for('update');
      if (!row) throw problems.notFound();
      // Read after the lock: what a request we waited for committed is visible now.
      const [paid] = await tx.select().from(payment).where(eq(payment.orderId, id));
      const [shipment] = await tx.select().from(fulfillment).where(eq(fulfillment.orderId, id));
      await apply(tx, { row, paid: paid!, shipment });
      return this.detail(tx, id);
    });
  }

  private async setStatus(tx: TenantTx, id: string, status: OrderRow['status']): Promise<void> {
    await tx.update(order).set({ status, updatedAt: new Date() }).where(eq(order.id, id));
  }

  private async record(
    tx: TenantTx,
    ctx: TenantContextOf,
    orderId: string,
    action: string,
    type: OrderEventType,
    { note, data = {} }: { note?: string | undefined; data?: Record<string, unknown> } = {},
  ): Promise<void> {
    await tx.insert(orderEvent).values({
      tenantId: ctx.tenantId,
      orderId,
      type,
      actorUserId: ctx.userId,
      note: note ?? null,
    });
    await tx.insert(auditLog).values({
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action,
      entityType: 'order',
      entityId: orderId,
      data,
    });
  }

  /**
   * Queues the shopper's mail about this change in the same transaction (task 26), so the mail
   * exists exactly when the change commits. The worker sends it.
   */
  private async notify(
    tx: TenantTx,
    ctx: TenantContextOf,
    orderId: string,
    kind: OrderMailKind,
  ): Promise<void> {
    await queueOrderMail(tx, ctx.tenantId, orderId, kind);
    const event = SMS_EVENTS[kind];
    if (!event) return;
    await queueOrderSms(tx, ctx.tenantId, orderId, event, this.config.sms);
    await queueOrderPush(tx, ctx.tenantId, orderId, event, this.config.push);
  }

  private async detail(tx: TenantTx, id: string): Promise<AdminOrder> {
    const [row] = await tx.select().from(order).where(eq(order.id, id));
    if (!row) throw problems.notFound();
    const lines = await tx
      .select()
      .from(orderLine)
      .where(eq(orderLine.orderId, id))
      .orderBy(asc(orderLine.position));
    const [paid] = await tx.select().from(payment).where(eq(payment.orderId, id));
    const [shipment] = await tx.select().from(fulfillment).where(eq(fulfillment.orderId, id));
    const refunds = await tx
      .select()
      .from(refund)
      .where(cancellationRefund(id))
      .orderBy(asc(refund.createdAt), asc(refund.id));
    const owed = summed(refunds);
    const returns = await tx
      .select({
        id: returnRequest.id,
        status: returnRequest.status,
        createdAt: returnRequest.createdAt,
      })
      .from(returnRequest)
      .where(eq(returnRequest.orderId, id))
      .orderBy(asc(returnRequest.createdAt), asc(returnRequest.id));
    const events = await tx
      .select()
      .from(orderEvent)
      .where(eq(orderEvent.orderId, id))
      .orderBy(asc(orderEvent.createdAt), asc(orderEvent.id));
    const money = (amount: number) => ({ amount, currency: row.currency });
    return {
      id: row.id,
      number: row.number,
      createdAt: row.createdAt.toISOString(),
      status: row.status,
      customerId: row.customerId,
      email: row.email,
      name: row.name,
      phone: row.phone,
      province: row.province,
      district: row.district,
      municipality: row.municipality,
      street: row.street,
      landmark: row.landmark,
      lines: lines.map((l) => ({
        id: l.id,
        productTitle: l.productTitle,
        variantLabel: l.variantLabel,
        sku: l.sku,
        unitPrice: money(l.unitPrice),
        quantity: l.quantity,
        lineTotal: money(l.lineTotal),
        returnable: l.returnable,
      })),
      subtotal: money(row.subtotal),
      ...orderDiscounts(row),
      delivery: {
        zoneName: row.deliveryZoneName,
        rateName: row.deliveryRateName,
        price: money(row.deliveryAmount),
      },
      total: money(row.total),
      payment: {
        method: paid!.method,
        status: paid!.status,
        reference: paid!.reference,
        confirmedAt: paid!.confirmedAt?.toISOString() ?? null,
        instructions: paid!.instructions,
      },
      fulfillment: shipment
        ? {
            status: shipment.status,
            courier: shipment.courier,
            trackingNumber: shipment.trackingNumber,
            shippedAt: shipment.shippedAt.toISOString(),
            deliveredAt: shipment.deliveredAt?.toISOString() ?? null,
          }
        : null,
      refund: owed
        ? {
            amount: money(owed.amount),
            createdAt: owed.createdAt.toISOString(),
            paidAt: owed.paidAt?.toISOString() ?? null,
            reference: owed.reference,
          }
        : null,
      returns: returns.map((r) => ({
        id: r.id,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
      })),
      events: events.map((e) => ({
        type: e.type,
        note: e.note,
        createdAt: e.createdAt.toISOString(),
      })),
    };
  }
}

const isOnline = (method: string) => (ONLINE_PAYMENT_METHODS as readonly string[]).includes(method);

/** An order's refunds as one: `paidAt` only when every one of them was sent. */
function summed(rows: (typeof refund.$inferSelect)[]) {
  const first = rows[0];
  if (!first) return null;
  const paid = rows.every((r) => r.paidAt);
  return {
    amount: rows.reduce((sum, r) => sum + r.amount, 0),
    createdAt: first.createdAt,
    paidAt: paid ? new Date(Math.max(...rows.map((r) => r.paidAt!.getTime()))) : null,
    reference: rows.findLast((r) => r.paidReference)?.paidReference ?? null,
  };
}
/** The refund of a cancelled order; refunds of returns belong to the return. */
const cancellationRefund = (orderId: string) =>
  and(eq(refund.orderId, orderId), isNull(refund.returnId));

/** Where the invoice reads an uploaded logo: under orders, so `orders:read` is enough. */
export const invoiceLogoPath = ({ assetKey, file }: LogoAsset) =>
  `/api/v1/admin/orders/invoice-logo/${assetKey}/${file}`;

/** By order number (`1042` or `#1042`), or part of the name, email or phone. */
function search(q: string): SQL | undefined {
  const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
  const digits = /^#?(\d{1,9})$/.exec(q)?.[1];
  return or(
    digits === undefined ? undefined : eq(order.number, Number(digits)),
    ilike(order.name, like),
    ilike(order.email, like),
    ilike(order.phone, like),
  );
}
