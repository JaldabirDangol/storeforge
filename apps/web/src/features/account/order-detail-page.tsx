import type { StoreOrder } from '@storeforge/contracts';
import { Badge } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { payMyOrder } from '../store/checkout-client';
import { RowsSkeleton } from '../store/loading';
import { OrderReturns } from '../store/order-returns';
import { OrderSummary } from '../store/order-summary';
import { PayButton, isOnline } from '../store/pay';
import { fetchMyOrder } from './account-client';
import { useSignInRedirect } from './account-nav';
import { OrderActions } from './order-actions';
import { orderDate, orderState } from './status';

/** One of the signed-in shopper's orders. Another shopper's order reads as not found. */
export function OrderDetailPage({ orderId }: { orderId: string }) {
  const toSignIn = useSignInRedirect();
  const [order, setOrder] = useState<StoreOrder | 'missing' | 'failed' | null>(null);

  useEffect(() => {
    let live = true;
    void fetchMyOrder(orderId).then((reply) => {
      if (!live) return;
      if (reply.ok) setOrder(reply.data);
      else if (reply.status === 401) toSignIn();
      else setOrder(reply.status === 404 ? 'missing' : 'failed');
    });
    return () => {
      live = false;
    };
  }, [orderId]);

  const back = <Link to="/account">All your orders</Link>;
  if (order === null) {
    return (
      <div className="mx-auto max-w-2xl">
        <RowsSkeleton label="Loading your order…" />
      </div>
    );
  }
  if (order === 'missing') {
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-2">
        <h1 className="text-2xl font-semibold">Order not found</h1>
        <p>This order is not in your account.</p>
        {back}
      </div>
    );
  }
  if (order === 'failed') {
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-2">
        <p>This order could not be loaded. Check your connection and reload the page.</p>
        {back}
      </div>
    );
  }
  const shown = orderState({
    status: order.status,
    fulfillmentStatus: order.fulfillment?.status ?? null,
  });
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      {back}
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">Order #{order.number}</h1>
        <Badge tone={shown.tone}>{shown.label}</Badge>
      </div>
      <p className="text-text-secondary">Placed {orderDate(order.createdAt)}</p>
      {order.payment.canPayOnline && isOnline(order.payment.method) ? (
        <PayButton
          method={order.payment.method}
          pay={(key) => payMyOrder(orderId, key)}
          onPaid={() => window.location.reload()}
        />
      ) : null}
      <OrderActions order={order} onChanged={setOrder} />
      <OrderSummary order={order} />
      <OrderReturns orderId={order.id} />
      <p>
        <Link to="/support" search={{ order: order.number }}>
          Ask about this order
        </Link>
      </p>
    </div>
  );
}
