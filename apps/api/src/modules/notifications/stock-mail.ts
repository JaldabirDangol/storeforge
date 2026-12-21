import {
  enqueueOutbox,
  type LowStockMail,
  type OutboxPayload,
  type TenantTx,
} from '@storeforge/db';
import type { MailMessage } from '../../platform/mail/index.js';

/** Line breaks and other control characters out of anything that ends up on one line. */
function oneLine(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
}

/** Writes the low stock mail to the outbox, inside the transaction that changed the stock. */
export async function queueLowStockMail(
  tx: TenantTx,
  tenantId: string,
  to: string,
  stock: LowStockMail,
): Promise<void> {
  await enqueueOutbox(tx, { kind: 'low-stock', tenantId, payload: { to, stock } });
}

export function renderLowStockMail(payload: OutboxPayload): MailMessage {
  const stock = payload.stock;
  if (!stock) throw new Error('low-stock mail without its items');
  const store = oneLine(stock.storeName) || 'your store';
  const items = stock.items.map((item) => {
    const variant = item.variant ? ` (${oneLine(item.variant)})` : '';
    const sku = item.sku ? ` [${oneLine(item.sku)}]` : '';
    return `- ${oneLine(item.title)}${variant}${sku}: ${item.available} left`;
  });
  return {
    to: oneLine(payload.to),
    subject: `Low stock | ${store}`,
    text: [
      `These items are down to ${stock.threshold} or fewer:`,
      '',
      ...items,
      ...(stock.more > 0 ? [`and ${stock.more} more.`] : []),
      '',
      'Open Stock in your dashboard to restock them. You are told once per item until it is',
      'restocked above that level.',
    ].join('\n'),
  };
}
