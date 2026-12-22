import {
  customerPushToken,
  enqueueOutbox,
  order,
  type OrderSms,
  type PushNotice,
  type TenantTx,
} from '@storeforge/db';
import { and, eq } from 'drizzle-orm';
import type { AppConfig } from '../../platform/config/index.js';

const NOTICES: Record<OrderSms['event'], { verb: string; body: string }> = {
  confirmed: { verb: 'confirmed', body: 'The store confirmed your order.' },
  shipped: { verb: 'shipped', body: 'Your order is on its way.' },
  delivered: { verb: 'delivered', body: 'Your order was delivered.' },
  cancelled: { verb: 'cancelled', body: 'Your order was cancelled.' },
};

/** What the notification says: the order number and what happened, nothing personal. */
export function orderPushNotice(number: number, event: OrderSms['event'], orderId: string) {
  const { verb, body } = NOTICES[event];
  return { title: `Order #${number} ${verb}`, body, data: { orderId } } satisfies PushNotice;
}

/**
 * Queues a push notification to the shopper app about an order staff moved (the same events as
 * the order texts), in the transaction of that change. Only for an order of an account that has
 * registered a device; the worker looks the devices up again when it sends, so a device removed
 * or an account deleted in between gets nothing. Off unless PUSH_DRIVER is set.
 */
export async function queueOrderPush(
  tx: TenantTx,
  tenantId: string,
  orderId: string,
  event: OrderSms['event'],
  push: AppConfig['push'],
): Promise<void> {
  if (!push) return;
  const [row] = await tx
    .select({ number: order.number, customerId: order.customerId })
    .from(order)
    .where(and(eq(order.tenantId, tenantId), eq(order.id, orderId)));
  if (!row?.customerId) return;
  const [device] = await tx
    .select({ id: customerPushToken.id })
    .from(customerPushToken)
    .where(
      and(
        eq(customerPushToken.tenantId, tenantId),
        eq(customerPushToken.customerId, row.customerId),
      ),
    )
    .limit(1);
  if (!device) return;
  await enqueueOutbox(tx, {
    kind: 'push-order',
    tenantId,
    payload: { to: row.customerId, push: orderPushNotice(row.number, event, orderId) },
  });
}
