import {
  Banner,
  Button,
  ConfirmDialog,
  Input,
  Money,
  PageHeader,
  Textarea,
  formatMoney,
  useToast,
} from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useMemo, useState, type FormEvent } from 'react';
import { ErrorMessage } from '../catalog/product-list';
import { shortDate } from '../catalog/status';
import { useResource } from '../catalog/use-resource';
import { RETURN_STATUS } from '../returns/client';
import { browserOrdersApi, type AdminOrder, type OrderAction, type OrdersApi } from './api';
import { OrderPayments } from '../payments/order-payments';
import { FulfillmentBadge, PaymentBadge } from './status';

const EVENTS: Record<AdminOrder['events'][number]['type'], string> = {
  placed: 'Order placed',
  confirmed: 'Confirmed',
  shipped: 'Handed to the courier',
  tracking_updated: 'Courier details changed',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  payment_confirmed: 'Payment received',
  note: 'Note',
  refunded: 'Refund paid',
};

/** One order: what to send where, its payment, the next steps and its history. */
export function OrderDetail({ orderId, api: injected }: { orderId: string; api?: OrdersApi }) {
  const api = useMemo(() => injected ?? browserOrdersApi(), [injected]);
  const toast = useToast();
  const me = useResource(() => api.me(), 'me');
  const { state, reload, retry, replace } = useResource(() => api.get(orderId), orderId);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const can = (permission: string) =>
    me.state.status === 'ready' &&
    (me.state.data.permissions as readonly string[]).includes(permission);

  if (state.status === 'loading') return <p>Loading the order…</p>;
  if (state.status === 'error') {
    return (
      <>
        <ErrorMessage error={state.error} what="this order" />
        <Button onClick={retry}>Try again</Button>
      </>
    );
  }
  const order = state.data;
  const { fulfillment, payment } = order;
  const open = order.status === 'pending' || order.status === 'confirmed';
  const online = payment.method === 'khalti' || payment.method === 'esewa';

  async function act(action: OrderAction): Promise<boolean> {
    setBusy(true);
    const result = await api.act(order.id, action);
    setBusy(false);
    if (result.ok) {
      replace(result.data, null);
      toast.show({ tone: 'success', title: `Order #${order.number} updated` });
    } else {
      toast.show({ tone: 'error', title: 'That did not work', description: result.message });
      void reload();
    }
    return result.ok;
  }

  /** Submits a small form as an action and clears it when it worked. */
  const submit =
    (toAction: (field: (name: string) => string) => OrderAction) =>
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const form = event.currentTarget;
      const data = new FormData(form);
      const value = data.get.bind(data);
      void act(toAction((name) => String(value(name) ?? '').trim())).then((ok) => {
        if (ok) form.reset();
      });
    };

  const shipment = (type: 'ship' | 'tracking') =>
    submit((field) => ({
      type,
      shipment: {
        courier: field('courier') || null,
        trackingNumber: field('trackingNumber') || null,
      },
    }));

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader
        title={`Order #${order.number}`}
        description={`Placed ${shortDate(order.createdAt)}`}
        actions={
          <span className="flex flex-wrap items-center gap-4">
            <Link to="/admin/orders/$orderId/invoice" params={{ orderId: order.id }}>
              Print invoice
            </Link>
            <Link to="/admin/print/slips" search={{ ids: order.id }}>
              Packing slip
            </Link>
            <Link to="/admin/print/labels" search={{ ids: order.id }}>
              Shipping label
            </Link>
            <Link to="/admin/orders">All orders</Link>
          </span>
        }
      />
      <p className="flex flex-wrap gap-2">
        <FulfillmentBadge status={order.status} fulfillmentStatus={fulfillment?.status ?? null} />
        <PaymentBadge method={payment.method} status={payment.status} />
      </p>
      {order.refund && !order.refund.paidAt ? (
        <Banner tone="warning" title="Refund due">
          {formatMoney(order.refund.amount)} is owed back to the customer.
        </Banner>
      ) : null}
      {order.refund?.paidAt ? (
        <p>
          Refunded {formatMoney(order.refund.amount)} on {shortDate(order.refund.paidAt)}
          {order.refund.reference ? `, reference ${order.refund.reference}` : ''}.
        </p>
      ) : order.refund && can('orders:refund') ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={submit((field) => ({ type: 'refund', reference: field('reference') }))}
        >
          <Input name="reference" label="Refund reference (optional)" maxLength={100} />
          <Button type="submit" disabled={busy}>
            Mark refund as paid
          </Button>
        </form>
      ) : null}

      {order.returns.length > 0 ? (
        <section aria-labelledby="returns">
          <h2 id="returns" className="font-semibold">
            Returns
          </h2>
          <ul>
            {order.returns.map((r) => (
              <li key={r.id}>
                <Link to="/admin/returns/$returnId" params={{ returnId: r.id }}>
                  Return asked {shortDate(r.createdAt)}
                </Link>{' '}
                <span className="text-text-muted">{RETURN_STATUS[r.status]}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="items">
        <h2 id="items" className="font-semibold">
          Items
        </h2>
        <ul className="divide-y divide-border border-y border-border">
          {order.lines.map((line, i) => (
            <li key={i} className="flex justify-between gap-4 py-2">
              <span>
                {line.quantity} × {line.productTitle}
                {line.variantLabel ? ` (${line.variantLabel})` : ''}
                {line.sku ? <span className="text-text-muted"> {line.sku}</span> : null}
              </span>
              <Money value={line.lineTotal} />
            </li>
          ))}
        </ul>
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
          <span>
            Delivery ({order.delivery.zoneName}, {order.delivery.rateName})
          </span>
          <Money value={order.delivery.price} />
        </p>
        <p className="flex justify-between font-semibold">
          <span>Total</span>
          <Money value={order.total} />
        </p>
      </section>

      <section aria-labelledby="customer">
        <h2 id="customer" className="font-semibold">
          Customer
        </h2>
        <p>
          {order.name}, {order.phone}, {order.email}
        </p>
        <p>
          {order.street}
          {order.landmark ? `, near ${order.landmark}` : ''}, {order.municipality}, {order.district}
          , {order.province}
        </p>
        {can('orders:fulfil') ? (
          <Button
            variant="quiet"
            className="self-start"
            disabled={busy}
            onClick={() => setBlocking(true)}
          >
            Block this customer
          </Button>
        ) : null}
      </section>

      <section aria-labelledby="payment" className="flex flex-col gap-2">
        <h2 id="payment" className="font-semibold">
          Payment
        </h2>
        {payment.status === 'paid' ? (
          <p>
            Received{payment.confirmedAt ? ` ${shortDate(payment.confirmedAt)}` : ''}
            {payment.reference ? `, reference ${payment.reference}` : ''}.
          </p>
        ) : online ? (
          <p>Waiting for the payment. It is marked received once the provider confirms it.</p>
        ) : can('payments:confirm') && order.status !== 'cancelled' ? (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={submit((field) => ({ type: 'pay', reference: field('reference') }))}
          >
            <Input
              name="reference"
              label={payment.method === 'cod' ? 'Reference (optional)' : 'Transfer reference'}
              required={payment.method === 'bank_transfer'}
              maxLength={100}
            />
            <Button type="submit" disabled={busy}>
              {payment.method === 'cod' ? 'Mark cash collected' : 'Mark as paid'}
            </Button>
          </form>
        ) : (
          <p>Not received yet.</p>
        )}
        {online || order.refund || payment.status === 'paid' ? (
          <OrderPayments
            // Reads again after anything that changed the order.
            key={order.events.length}
            orderId={order.id}
            canCheck={can('payments:confirm')}
            canRefund={can('orders:refund')}
            onChanged={() => void reload()}
          />
        ) : null}
      </section>

      <section aria-labelledby="fulfilment" className="flex flex-col gap-2">
        <h2 id="fulfilment" className="font-semibold">
          Fulfilment
        </h2>
        {fulfillment ? (
          <p>
            Courier: {fulfillment.courier ?? 'not given'}. Tracking number:{' '}
            {fulfillment.trackingNumber ?? 'not given'}.
          </p>
        ) : null}
        {can('orders:fulfil') ? (
          <>
            {order.status === 'pending' ? (
              <Button
                variant="primary"
                className="self-start"
                disabled={busy}
                onClick={() => void act({ type: 'confirm' })}
              >
                Confirm order
              </Button>
            ) : null}
            {order.status !== 'cancelled' && (fulfillment || order.status === 'confirmed') ? (
              <form
                // Remounts with the saved values after each change.
                key={`${fulfillment?.courier}|${fulfillment?.trackingNumber}`}
                className="flex flex-wrap items-end gap-2"
                onSubmit={shipment(fulfillment ? 'tracking' : 'ship')}
              >
                <Input
                  name="courier"
                  label="Courier"
                  maxLength={80}
                  defaultValue={fulfillment?.courier ?? ''}
                />
                <Input
                  name="trackingNumber"
                  label="Tracking number"
                  maxLength={100}
                  defaultValue={fulfillment?.trackingNumber ?? ''}
                />
                <Button type="submit" disabled={busy}>
                  {fulfillment ? 'Save tracking' : 'Mark as shipped'}
                </Button>
              </form>
            ) : null}
            {order.status === 'confirmed' && fulfillment ? (
              <Button
                variant="primary"
                className="self-start"
                disabled={busy}
                onClick={() => void act({ type: 'deliver' })}
              >
                Mark as delivered
              </Button>
            ) : null}
          </>
        ) : null}
        {open && can('orders:refund') ? (
          <Button
            variant="quiet"
            className="self-start"
            disabled={busy}
            onClick={() => setCancelling(true)}
          >
            Cancel order
          </Button>
        ) : null}
      </section>

      <section aria-labelledby="history" className="flex flex-col gap-2">
        <h2 id="history" className="font-semibold">
          History
        </h2>
        <ol className="flex flex-col gap-1">
          {order.events.map((e, i) => (
            <li key={i}>
              <span className="text-text-muted">{shortDate(e.createdAt)}</span> {EVENTS[e.type]}
              {e.note ? `: ${e.note}` : ''}
            </li>
          ))}
        </ol>
        {can('orders:fulfil') ? (
          <form
            className="flex flex-col items-start gap-2"
            onSubmit={submit((field) => ({ type: 'note', note: field('note') }))}
          >
            <Textarea name="note" label="Staff note" required maxLength={500} />
            <Button type="submit" disabled={busy}>
              Add note
            </Button>
          </form>
        ) : null}
      </section>

      <ConfirmDialog
        open={blocking}
        onOpenChange={setBlocking}
        title="Block this customer?"
        description={`New orders from ${order.phone} or ${order.email} will be refused. You can undo this on the Customers page.`}
        confirmLabel="Block"
        cancelLabel="Do not block"
        onConfirm={async () => {
          if (!(await act({ type: 'block', phone: order.phone, email: order.email }))) {
            throw new Error('block failed');
          }
        }}
      />

      <ConfirmDialog
        open={cancelling}
        onOpenChange={setCancelling}
        title={`Cancel order #${order.number}?`}
        description="The items go back into stock. This cannot be undone."
        confirmLabel="Cancel order"
        cancelLabel="Keep order"
        onConfirm={async () => {
          if (!(await act({ type: 'cancel' }))) throw new Error('cancel failed');
        }}
      />
    </div>
  );
}
