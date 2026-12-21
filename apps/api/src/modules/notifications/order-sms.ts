import {
  customer,
  enqueueOutbox,
  fulfillment,
  order,
  tenantSettings,
  type OrderSms,
  type TenantTx,
} from '@storeforge/db';
import { normalizeNepaliMobile } from '@storeforge/contracts';
import { eq } from 'drizzle-orm';
import { takeSmsBudget, type SmsLimits } from '../../platform/sms/index.js';

/**
 * Texts the shopper that their order moved, when the store has that on. Only events staff cause:
 * placing an order is public, and a text for it would let anyone make the store message any
 * number. An account's order goes to its verified number if it has one, unless the shopper said
 * no; a guest's to the delivery number. Never fails the order change.
 */
export async function queueOrderSms(
  tx: TenantTx,
  tenantId: string,
  orderId: string,
  event: OrderSms['event'],
  limits: SmsLimits | undefined,
): Promise<void> {
  if (!limits) return;
  const [settings] = await tx
    .select({ on: tenantSettings.smsOrderUpdates, storeName: tenantSettings.storeName })
    .from(tenantSettings);
  if (!settings?.on) return;
  const [row] = await tx.select().from(order).where(eq(order.id, orderId));
  if (!row) return;
  const [account] = row.customerId
    ? await tx
        .select({ loginPhone: customer.loginPhone, wants: customer.smsOrderUpdates })
        .from(customer)
        .where(eq(customer.id, row.customerId))
    : [];
  if (account && !account.wants) return;
  const to = account?.loginPhone ?? normalizeNepaliMobile(row.phone);
  if (!to || !(await takeSmsBudget(tx, tenantId, limits))) return;
  const [shipment] = await tx.select().from(fulfillment).where(eq(fulfillment.orderId, orderId));
  await enqueueOutbox(tx, {
    kind: 'sms-order',
    tenantId,
    payload: {
      to,
      businessName: settings.storeName,
      orderSms: {
        number: row.number,
        event,
        courier: shipment?.courier ?? null,
        trackingNumber: shipment?.trackingNumber ?? null,
      },
    },
  });
}
