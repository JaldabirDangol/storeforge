import type { StoreOrder } from '@storeforge/contracts';
import { Button } from '@storeforge/ui';
import { Link, useLocation } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { RowsSkeleton } from './loading';
import { fetchOrder, payOrder } from './checkout-client';
import { OrderReturns } from './order-returns';
import { OrderSummary } from './order-summary';
import { PayButton, isOnline, keptOrderToken } from './pay';

/**
 * The token is in the URL fragment, which browsers never send to a server. Coming back from a
 * payment provider there is none, and the one kept for this tab is used.
 */
export function OrderPage({ orderId }: { orderId: string }) {
  const hash = useLocation({ select: (l) => l.hash });
  const returned = useLocation({ select: (l) => 'payment' in l.search });
  const [order, setOrder] = useState<StoreOrder | null>();
  const [token, setToken] = useState('');
  const [loads, setLoads] = useState(0);

  useEffect(() => {
    const use = hash || keptOrderToken(orderId);
    setToken(use);
    void fetchOrder(orderId, use).then((r) => setOrder(r.ok ? r.data : null));
  }, [orderId, hash, loads]);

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
        {returned
          ? 'To see your order and its payment, open the link in your order confirmation email. '
          : 'This order could not be opened. The link may have expired. '}
        <Link to="/">Back to shop</Link>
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
      {order.payment.canPayOnline && isOnline(order.payment.method) ? (
        <div className="flex flex-col gap-2">
          <p role="status" className="font-semibold">
            {returned
              ? 'Your payment has not been confirmed yet. If you paid, wait a moment and check again; do not pay twice.'
              : 'Your order is not paid yet.'}
          </p>
          <PayButton
            method={order.payment.method}
            pay={(key) => payOrder(orderId, token, key)}
            onPaid={() => setLoads((n) => n + 1)}
          />
          <Button variant="quiet" className="self-start" onClick={() => setLoads((n) => n + 1)}>
            Check again
          </Button>
        </div>
      ) : null}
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
