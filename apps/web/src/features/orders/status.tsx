import { Badge } from '@storeforge/ui';
import type { AdminOrderSummary } from './api';

export function FulfillmentBadge({
  status,
  fulfillmentStatus,
}: Pick<AdminOrderSummary, 'status' | 'fulfillmentStatus'>) {
  if (status === 'cancelled') return <Badge tone="danger">Cancelled</Badge>;
  if (fulfillmentStatus === 'delivered') return <Badge tone="success">Delivered</Badge>;
  if (fulfillmentStatus === 'out_for_delivery') {
    return <Badge tone="info">Out for delivery</Badge>;
  }
  return status === 'pending' ? (
    <Badge tone="warning">Pending</Badge>
  ) : (
    <Badge tone="accent">Confirmed, to ship</Badge>
  );
}

const METHODS = {
  cod: 'COD',
  bank_transfer: 'Bank transfer',
  khalti: 'Khalti',
  esewa: 'eSewa',
} as const;

export function PaymentBadge({
  method,
  status,
}: {
  method: AdminOrderSummary['paymentMethod'];
  status: AdminOrderSummary['paymentStatus'];
}) {
  return (
    <Badge tone={status === 'paid' ? 'success' : 'neutral'}>
      {METHODS[method]} {status === 'paid' ? 'paid' : 'pending'}
    </Badge>
  );
}
