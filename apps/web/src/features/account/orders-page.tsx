import type { ShopperOrderSummary } from '@storeforge/contracts';
import { Badge, Banner, Button, Money } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { fetchMyOrders } from './account-client';
import { RowsSkeleton } from '../store/loading';
import { AccountNav, useSignInRedirect } from './account-nav';
import { orderDate, orderState } from './status';

type State =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; orders: ShopperOrderSummary[]; next: string | null };

/** The shopper's orders at this store, newest first, guest orders claimed at sign-in included. */
export function OrdersPage() {
  const toSignIn = useSignInRedirect();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [more, setMore] = useState<'idle' | 'busy' | 'failed'>('idle');

  useEffect(() => {
    let live = true;
    void fetchMyOrders().then((reply) => {
      if (!live) return;
      if (reply.ok) {
        setState({ kind: 'ready', orders: reply.data.data, next: reply.data.page.nextCursor });
      } else if (reply.status === 401) toSignIn();
      else setState({ kind: 'failed' });
    });
    return () => {
      live = false;
    };
  }, []);

  async function loadMore() {
    if (state.kind !== 'ready' || !state.next) return;
    setMore('busy');
    const reply = await fetchMyOrders(state.next);
    if (!reply.ok) {
      if (reply.status === 401) toSignIn();
      setMore('failed');
      return;
    }
    setMore('idle');
    setState({
      kind: 'ready',
      orders: [...state.orders, ...reply.data.data],
      next: reply.data.page.nextCursor,
    });
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <AccountNav />
      {state.kind === 'loading' ? <RowsSkeleton label="Loading your orders…" rows={4} /> : null}
      {state.kind === 'failed' ? (
        <Banner tone="danger" title="Your orders could not be loaded.">
          Check your connection and reload the page.
        </Banner>
      ) : null}
      {state.kind === 'ready' && state.orders.length === 0 ? (
        <div className="flex flex-col gap-2 py-6">
          <p className="font-semibold">No orders yet</p>
          <p className="text-text-secondary">
            Orders you place while signed in show here, and so do earlier orders placed with this
            email.
          </p>
          <Link to="/">Start shopping</Link>
        </div>
      ) : null}
      {state.kind === 'ready' && state.orders.length > 0 ? (
        <>
          <ul className="divide-y divide-border border-y border-border">
            {state.orders.map((order) => {
              const shown = orderState(order);
              return (
                <li key={order.id}>
                  <Link
                    to="/account/orders/$orderId"
                    params={{ orderId: order.id }}
                    className="flex items-center justify-between gap-4 py-3 text-text-primary no-underline ease-state hover:bg-surface-sunken"
                  >
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="font-semibold">Order #{order.number}</span>
                      <span className="text-sm text-text-secondary">
                        {orderDate(order.createdAt)} · {order.itemCount}{' '}
                        {order.itemCount === 1 ? 'item' : 'items'}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <Money value={order.total} />
                      <Badge tone={shown.tone}>{shown.label}</Badge>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          {more === 'failed' ? (
            <p role="alert" className="animate-enter text-danger">
              More orders could not be loaded. Try again.
            </p>
          ) : null}
          {state.next ? (
            <Button loading={more === 'busy'} onClick={() => void loadMore()}>
              Show more orders
            </Button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
