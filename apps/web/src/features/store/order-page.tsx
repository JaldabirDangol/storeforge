import type { StoreOrder } from '@storeforge/contracts';
import { Money } from '@storeforge/ui';
import { Link, useLocation } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { fetchOrder } from './checkout-client';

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
      {order.status === 'cancelled' ? (
        <p className="font-semibold">This order was cancelled.</p>
      ) : order.fulfillment ? (
        <div>
          <p className="font-semibold">
            {order.fulfillment.status === 'delivered' ? 'Delivered' : 'Out for delivery'}
          </p>
          {order.fulfillment.courier ? <p>Courier: {order.fulfillment.courier}</p> : null}
          {order.fulfillment.trackingNumber ? (
            <p>Tracking number: {order.fulfillment.trackingNumber}</p>
          ) : null}
        </div>
      ) : null}
      <ul className="divide-y divide-border border-y border-border">
        {order.lines.map((line, i) => (
          <li key={i} className="flex justify-between gap-4 py-2">
            <span>
              {line.quantity} × {line.productTitle}
              {line.variantLabel ? ` (${line.variantLabel})` : ''}
            </span>
            <Money value={line.lineTotal} />
          </li>
        ))}
      </ul>
      <div>
        <p className="flex justify-between">
          <span>Subtotal</span>
          <Money value={order.subtotal} />
        </p>
        {order.discount ? (
          <p className="flex justify-between">
            <span>Discount {order.discount.code}</span>
            <span>
              −<Money value={order.discount.amount} />
            </span>
          </p>
        ) : null}
        <p className="flex justify-between">
          <span>Delivery ({order.delivery.rateName})</span>
          <Money value={order.delivery.price} />
        </p>
        <p className="flex justify-between text-lg font-semibold">
          <span>Total</span>
          <Money value={order.total} />
        </p>
      </div>
      {order.payment.status === 'paid' ? (
        <p>Payment received.</p>
      ) : order.status === 'cancelled' ? null : order.payment.method === 'cod' ? (
        <p>Pay in cash when your order arrives.</p>
      ) : (
        <div>
          <p className="font-semibold">Pay by bank transfer</p>
          <p className="whitespace-pre-line">{order.payment.instructions}</p>
          <p>Quote order #{order.number} with your payment.</p>
        </div>
      )}
      <p>
        Delivering to {order.name}, {order.phone}: {order.street}
        {order.landmark ? `, near ${order.landmark}` : ''}, {order.municipality}, {order.district},{' '}
        {order.province}.
      </p>
      <Link to="/">Continue shopping</Link>
    </div>
  );
}
