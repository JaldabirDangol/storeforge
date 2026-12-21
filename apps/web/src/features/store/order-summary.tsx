import type { StoreOrder } from '@storeforge/contracts';
import { Money } from '@storeforge/ui';
import { PROVIDER_NAMES, isOnline } from './pay';

/**
 * An order's state, items, totals, payment and delivery address. Shared by the guest status
 * page (opened with the emailed link) and the signed-in shopper's order page.
 */
export function OrderSummary({ order }: { order: StoreOrder }) {
  return (
    <>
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
        {order.points ? (
          <p className="flex justify-between">
            <span>Points ({order.points.used})</span>
            <span>
              −<Money value={order.points.amount} />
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
      ) : isOnline(order.payment.method) ? (
        <p>Payment through {PROVIDER_NAMES[order.payment.method]} is not confirmed yet.</p>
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
    </>
  );
}
