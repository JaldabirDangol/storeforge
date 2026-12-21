import type { ReorderResult, StoreOrder } from '@storeforge/contracts';
import { Banner, Button, ConfirmDialog } from '@storeforge/ui';
import { Link, useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import { fetchCart } from '../store/cart-client';
import { cancelMyOrder, reorder } from './account-client';

/** Order again, and cancel while the store has not confirmed the order. */
export function OrderActions({
  order,
  onChanged,
}: {
  order: StoreOrder;
  onChanged: (next: StoreOrder) => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [missed, setMissed] = useState<ReorderResult['missed']>([]);
  const [error, setError] = useState('');

  async function again() {
    setBusy(true);
    setError('');
    setMissed([]);
    const reply = await reorder(order.id);
    setBusy(false);
    if (!reply.ok) {
      setError('The items could not be added to your bag. Try again.');
      return;
    }
    void fetchCart();
    if (reply.data.missed.length === 0) router.history.push('/cart');
    else setMissed(reply.data.missed);
  }

  async function cancel() {
    const reply = await cancelMyOrder(order.id);
    if (reply.ok) onChanged(reply.data);
    else throw new Error(reply.code);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button loading={busy} onClick={() => void again()}>
          Order again
        </Button>
        {order.status === 'pending' ? (
          <Button variant="quiet" onClick={() => setAsking(true)}>
            Cancel order
          </Button>
        ) : null}
      </div>
      {error ? <Banner tone="danger" title={error} live /> : null}
      {missed.length > 0 ? (
        <Banner tone="warning" title="Not everything could be added" live>
          <ul>
            {missed.map((m, i) => (
              <li key={i}>
                {m.productTitle}
                {m.variantLabel ? ` (${m.variantLabel})` : ''}: {m.added} of {m.requested} added
              </li>
            ))}
          </ul>
          <Link to="/cart" className="underline">
            Go to your bag
          </Link>
        </Banner>
      ) : null}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={`Cancel order #${order.number}?`}
        description={
          order.payment.status === 'paid'
            ? 'The store will be asked to refund you. This cannot be undone.'
            : 'This cannot be undone.'
        }
        confirmLabel="Cancel order"
        cancelLabel="Keep order"
        errorMessage="The order could not be cancelled. The store may have confirmed it already."
        onConfirm={cancel}
      />
    </div>
  );
}
