import type { StoreOrder } from '@storeforge/contracts';
import { Link, useLocation } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { RowsSkeleton } from './loading';
import { fetchOrder } from './checkout-client';
import { OrderReturns } from './order-returns';
import { OrderSummary } from './order-summary';

/** The token is in the URL fragment, which browsers never send to a server. */
export function OrderPage({ orderId }: { orderId: string }) {
  const token = useLocation({ select: (l) => l.hash });
  const [order, setOrder] = useState<StoreOrder | null>();

  useEffect(() => {
    void fetchOrder(orderId, token).then((r) => setOrder(r.ok ? r.data : null));
  }, [orderId, token]);

  if (order === undefined) {
    return (
      <div className="mx-auto max-w-2xl">
        <RowsSkeleton label="Loading your order…" />
      </div>
    );
  }
  if (order === null) {
    return (
      <p>
        This order could not be opened. The link may have expired. <Link to="/">Back to shop</Link>
      </p>
    );
  }
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <div className="flex items-center gap-3">
        <svg
          viewBox="0 0 24 24"
          width="32"
          height="32"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          aria-hidden="true"
          className="shrink-0 text-success"
        >
          <circle cx="12" cy="12" r="10" />
          <path className="store-draw" pathLength={1} d="M7.5 12.5l3 3 6-6.5" />
        </svg>
        <h1 className="text-2xl font-semibold">Order #{order.number} placed</h1>
      </div>
      <p>Thank you, {order.name}. Keep this page’s link to see your order again.</p>
      <OrderSummary order={order} />
      <OrderReturns orderId={orderId} token={token} />
      <p>
        <Link to="/account/sign-in" search={{ email: order.email, redirect: '/account' }}>
          Sign in with {order.email}
        </Link>{' '}
        to keep all your orders from this shop in one place.
      </p>
      <Link to="/">Continue shopping</Link>
    </div>
  );
}
