import type { StoreOrder } from '@storeforge/contracts';
import { Link, useLocation } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { fetchOrder } from './checkout-client';
import { OrderSummary } from './order-summary';

/** The token is in the URL fragment, which browsers never send to a server. */
export function OrderPage({ orderId }: { orderId: string }) {
  const token = useLocation({ select: (l) => l.hash });
  const [order, setOrder] = useState<StoreOrder | null>();

  useEffect(() => {
    void fetchOrder(orderId, token).then((r) => setOrder(r.ok ? r.data : null));
  }, [orderId, token]);

  if (order === undefined) return <p>Loading your order…</p>;
  if (order === null) {
    return (
      <p>
        This order could not be opened. The link may have expired. <Link to="/">Back to shop</Link>
      </p>
    );
  }
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">Order #{order.number} placed</h1>
      <p>Thank you, {order.name}. Keep this page’s link to see your order again.</p>
      <OrderSummary order={order} />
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
