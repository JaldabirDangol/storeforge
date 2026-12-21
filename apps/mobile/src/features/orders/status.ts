/**
 * Words for an order's state, from the fields the API sends. Nothing here decides anything: it
 * names the state the order is in and lays out the steps the backend knows.
 */
import type { BadgeTone, TimelineItem } from '@/ui';
import type { StoreOrder, ShopperOrderSummary } from '@/api';

type Status = StoreOrder['status'];
type Fulfilment = NonNullable<ShopperOrderSummary['fulfillmentStatus']>;
type Method = StoreOrder['payment']['method'];

export const PAYMENT_METHOD: Record<Method, string> = {
  cod: 'Cash on delivery',
  bank_transfer: 'Bank transfer',
  khalti: 'Khalti',
  esewa: 'eSewa',
};

/** What a shopper is told about an order, in one or two words (as on the web). */
export function orderState(
  status: Status,
  fulfillment: Fulfilment | null,
): {
  label: string;
  tone: BadgeTone;
} {
  if (status === 'cancelled') return { label: 'Cancelled', tone: 'danger' };
  if (fulfillment === 'delivered') return { label: 'Delivered', tone: 'success' };
  if (fulfillment === 'out_for_delivery') return { label: 'Out for delivery', tone: 'info' };
  if (status === 'confirmed' || status === 'fulfilled')
    return { label: 'Confirmed', tone: 'accent' };
  return { label: 'Placed', tone: 'neutral' };
}

export function paymentState(
  method: Method,
  status: 'pending' | 'paid',
  orderStatus: Status,
): { label: string; tone: BadgeTone } | null {
  if (status === 'paid') return { label: 'Paid', tone: 'success' };
  if (orderStatus === 'cancelled') return null;
  if (method === 'cod') return { label: 'Pay on delivery', tone: 'neutral' };
  return { label: 'Not paid yet', tone: 'warning' };
}

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const dateTimeFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
});

/** `21 Dec 2026`. */
export function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : dateFormat.format(date);
}

/** `21 Dec, 14:40`. */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : dateTimeFormat.format(date);
}

/**
 * The tracking steps the backend has: placed, confirmed, out for delivery (courier and tracking
 * number when given), delivered; or placed then cancelled.
 */
export function trackingSteps(order: StoreOrder): TimelineItem[] {
  const placed: TimelineItem = {
    key: 'placed',
    title: 'Order placed',
    detail: formatDateTime(order.createdAt),
    state: 'done',
  };
  if (order.status === 'cancelled') {
    return [placed, { key: 'cancelled', title: 'Cancelled', state: 'failed' }];
  }
  const fulfillment = order.fulfillment;
  const reached =
    fulfillment?.status === 'delivered'
      ? 3
      : fulfillment?.status === 'out_for_delivery'
        ? 2
        : order.status === 'confirmed' || order.status === 'fulfilled'
          ? 1
          : 0;
  const shipping = [
    fulfillment?.courier ? fulfillment.courier : null,
    fulfillment?.trackingNumber ? `Tracking ${fulfillment.trackingNumber}` : null,
    fulfillment?.shippedAt ? formatDateTime(fulfillment.shippedAt) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const steps: Omit<TimelineItem, 'state'>[] = [
    placed,
    { key: 'confirmed', title: 'Confirmed by the store' },
    {
      key: 'out_for_delivery',
      title: 'Out for delivery',
      ...(shipping ? { detail: shipping } : {}),
    },
    {
      key: 'delivered',
      title: 'Delivered',
      ...(fulfillment?.deliveredAt ? { detail: formatDateTime(fulfillment.deliveredAt) } : {}),
    },
  ];
  return steps.map((step, i) => ({
    ...step,
    state:
      i < reached || (i === 3 && reached === 3) ? 'done' : i === reached ? 'current' : 'upcoming',
  }));
}
