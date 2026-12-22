import {
  enqueueOutbox,
  fulfillment,
  order,
  orderLine,
  payment,
  tenantSettings,
  type OrderMail,
  type OrderMailKind,
  type TenantTx,
} from '@storeforge/db';
import { asc, eq } from 'drizzle-orm';

/** What replaces the address on the orders of a deleted account. Nothing is mailed to it. */
export const ERASED_EMAIL = 'deleted-account@invalid';

export interface QueueOrderMailOptions {
  /** The order status link with its token (`order-placed` only: later mail cannot rebuild it). */
  statusUrl?: string;
  /** `order-cancelled` only: the shopper asked for it. */
  cancelledByShopper?: boolean;
  now?: Date;
}

/**
 * Writes one order mail to the outbox for the worker (roadmap task 26). Call it inside the
 * transaction that makes the change, after the change: the row copies the order as it now
 * stands, and exists exactly when the change commits. Returns the outbox row id, or null for an
 * order of a deleted account, which has nobody to tell.
 *
 * This is how orders and checkout tell notifications about an order event without importing a
 * mail service (docs/architecture/modules.md, "Side effects flow through events").
 */
export async function queueOrderMail(
  tx: TenantTx,
  tenantId: string,
  orderId: string,
  kind: OrderMailKind,
  { statusUrl, cancelledByShopper, now }: QueueOrderMailOptions = {},
): Promise<string | null> {
  const { to, order: mail } = await snapshot(tx, orderId, kind);
  if (to === ERASED_EMAIL) return null;
  if (cancelledByShopper) mail.cancelledByShopper = true;
  return enqueueOutbox(
    tx,
    { kind, tenantId, payload: { to, ...(statusUrl ? { url: statusUrl } : {}), order: mail } },
    now,
  );
}

/** Tells the store about a new order, at its contact email; without one there is nobody to tell. */
export async function queueNewOrderMail(
  tx: TenantTx,
  tenantId: string,
  orderId: string,
): Promise<void> {
  const { order: mail } = await snapshot(tx, orderId, 'order-new');
  if (!mail.storeEmail) return;
  await enqueueOutbox(tx, {
    kind: 'order-new',
    tenantId,
    payload: { to: mail.storeEmail, order: mail },
  });
}

async function snapshot(
  tx: TenantTx,
  orderId: string,
  kind: OrderMailKind,
): Promise<{ to: string; order: OrderMail }> {
  const [row] = await tx.select().from(order).where(eq(order.id, orderId));
  if (!row) throw new Error(`order ${orderId} not found while queueing ${kind}`);
  const lines = await tx
    .select()
    .from(orderLine)
    .where(eq(orderLine.orderId, orderId))
    .orderBy(asc(orderLine.position));
  const [paid] = await tx.select().from(payment).where(eq(payment.orderId, orderId));
  const [shipment] = await tx.select().from(fulfillment).where(eq(fulfillment.orderId, orderId));
  const [settings] = await tx
    .select({
      storeName: tenantSettings.storeName,
      contactEmail: tenantSettings.contactEmail,
      contactPhone: tenantSettings.contactPhone,
    })
    .from(tenantSettings);

  const mail: OrderMail = {
    storeName: settings?.storeName ?? '',
    storeEmail: settings?.contactEmail ?? null,
    storePhone: settings?.contactPhone ?? null,
    number: row.number,
    name: row.name,
    currency: row.currency,
    lines: lines.map((l) => ({
      title: l.productTitle,
      variant: l.variantLabel,
      quantity: l.quantity,
      lineTotal: l.lineTotal,
    })),
    subtotal: row.subtotal,
    discountCode: row.discountCode,
    discountAmount: row.discountAmount,
    offers: row.appliedDiscounts.map(({ kind, name, amount }) => ({ kind, name, amount })),
    deliveryRateName: row.deliveryRateName,
    deliveryAmount: row.deliveryAmount,
    total: row.total,
    paymentMethod: paid?.method ?? 'cod',
    paymentStatus: paid?.status ?? 'pending',
    paymentInstructions: paid?.instructions ?? null,
    courier: shipment?.courier ?? null,
    trackingNumber: shipment?.trackingNumber ?? null,
  };
  return { to: row.email, order: mail };
}
