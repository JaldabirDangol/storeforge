import type { ShopperOrderSummary } from '@storeforge/contracts';

type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

/** What a shopper is told about an order, in one or two words. */
export function orderState(order: Pick<ShopperOrderSummary, 'status' | 'fulfillmentStatus'>): {
  label: string;
  tone: Tone;
} {
  if (order.status === 'cancelled') return { label: 'Cancelled', tone: 'danger' };
  if (order.fulfillmentStatus === 'delivered') return { label: 'Delivered', tone: 'success' };
  if (order.fulfillmentStatus === 'out_for_delivery') {
    return { label: 'Out for delivery', tone: 'info' };
  }
  if (order.status === 'confirmed') return { label: 'Confirmed', tone: 'accent' };
  return { label: 'Placed', tone: 'neutral' };
}

const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium' });

export const orderDate = (iso: string) => dateFormat.format(new Date(iso));
