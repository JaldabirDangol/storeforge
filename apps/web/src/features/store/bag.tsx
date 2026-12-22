/** The bag's lines and total, shared by the drawer and the bag page. */
import { OfferLines } from './offers';
import type { Cart, CartLine } from '@storeforge/contracts';
import { Button, Money, Swap, buttonVariants, leave, useListMotion } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { addCartItem, fetchCart, removeCartItem, setCartQuantity, useCart } from './cart-client';
import { RowsSkeleton } from './loading';
import { UndoNotice } from './undo-notice';

function lineNote(line: CartLine): string | null {
  if (line.status === 'unavailable') return 'No longer available. Remove it to continue.';
  if (line.status === 'out_of_stock') return 'Out of stock. Remove it to continue.';
  if (line.status === 'insufficient_stock') return `Only ${line.availableQuantity} left.`;
  return null;
}

const FAILED = 'Could not update your bag. Try again.';

/**
 * Quantities change on screen at once and are corrected by the API's answer. Money is never
 * guessed: totals dim until the API has worked them out.
 */
export function useBag() {
  const cart = useCart();
  const [wanted, setWanted] = useState<Readonly<Record<string, number>>>({});
  const latest = useRef(new Map<string, number>());
  const [waiting, setWaiting] = useState(0);
  const [error, setError] = useState('');
  const [removed, setRemoved] = useState<CartLine | null>(null);

  useEffect(() => {
    void fetchCart();
  }, []);

  async function run(request: () => Promise<Cart | null>): Promise<boolean> {
    setError('');
    setWaiting((n) => n + 1);
    const ok = (await request()) !== null;
    setWaiting((n) => n - 1);
    if (!ok) setError(FAILED);
    return ok;
  }

  async function setQuantity(line: CartLine, quantity: number) {
    setRemoved(null);
    setWanted((all) => ({ ...all, [line.id]: quantity }));
    const sending = latest.current.has(line.id);
    latest.current.set(line.id, quantity);
    // Quick presses: the request on its way is followed by one with the last number only.
    if (sending) return;
    await run(async () => {
      let cart: Cart | null;
      let sent: number;
      do {
        sent = latest.current.get(line.id)!;
        cart = await setCartQuantity(line.id, sent);
      } while (cart && latest.current.get(line.id) !== sent);
      return cart;
    });
    latest.current.delete(line.id);
    setWanted(({ [line.id]: _, ...rest }) => rest);
  }

  async function remove(line: CartLine, row: HTMLElement | null) {
    if (row?.hasAttribute('data-leaving')) return;
    setRemoved(null);
    const gone = new Promise<void>((resolve) => leave(row, resolve));
    if (await run(() => removeCartItem(line.id, gone))) setRemoved(line);
    else row?.removeAttribute('data-leaving');
  }

  async function undo({ variantId, quantity }: CartLine) {
    if (variantId && (await run(() => addCartItem(variantId, quantity)))) setRemoved(null);
  }

  return { cart, wanted, saving: waiting > 0, error, removed, setQuantity, remove, undo };
}

export type Bag = ReturnType<typeof useBag>;

function Line({ line, bag, onLeave }: { line: CartLine; bag: Bag; onLeave?: () => void }) {
  const row = useRef<HTMLLIElement>(null);
  const note = lineNote(line);
  const fixed = line.status === 'unavailable' || line.status === 'out_of_stock';
  const quantity = bag.wanted[line.id] ?? line.quantity;
  return (
    <li ref={row} className="flex gap-4 py-4">
      {line.image ? (
        <img
          src={line.image.url}
          alt={line.image.altText ?? ''}
          width={80}
          height={80}
          className="size-20 shrink-0 rounded-md object-cover"
        />
      ) : (
        <div aria-hidden="true" className="size-20 shrink-0 rounded-md bg-surface-sunken" />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {line.productSlug ? (
          <Link
            to="/p/$slug"
            params={{ slug: line.productSlug }}
            onClick={onLeave}
            className="font-medium"
          >
            {line.productTitle}
          </Link>
        ) : (
          <span className="font-medium">{line.productTitle}</span>
        )}
        {line.variantLabel ? (
          <span className="text-sm text-text-secondary">{line.variantLabel}</span>
        ) : null}
        {note ? <p className="animate-enter text-sm font-medium">{note}</p> : null}
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {fixed ? null : (
            <>
              <Button
                aria-label={`One fewer ${line.productTitle}`}
                disabled={quantity <= 1}
                onClick={() => void bag.setQuantity(line, quantity - 1)}
              >
                −
              </Button>
              <span className="min-w-6 text-center tabular">
                <Swap value={quantity}>{quantity}</Swap>
              </span>
              <Button
                aria-label={`One more ${line.productTitle}`}
                disabled={line.status !== 'ok'}
                onClick={() => void bag.setQuantity(line, quantity + 1)}
              >
                +
              </Button>
            </>
          )}
          <Button
            variant="quiet"
            aria-label={`Remove ${line.productTitle}`}
            onClick={() => void bag.remove(line, row.current)}
          >
            Remove
          </Button>
        </div>
      </div>
      {line.lineTotal ? (
        <span
          className={`store-settling shrink-0 font-semibold ${quantity === line.quantity ? '' : 'is-waiting'}`}
        >
          <Swap value={line.lineTotal.amount}>
            <Money value={line.lineTotal} />
          </Swap>
        </span>
      ) : null}
    </li>
  );
}

/** Everything above the total: the message, what was removed, and the lines or why there are none. */
export function BagLines({ bag, onLeave }: { bag: Bag; onLeave?: () => void }) {
  const { cart, removed } = bag;
  const list = useListMotion<HTMLUListElement>();
  return (
    <>
      <p role="alert" className="text-base text-danger empty:hidden">
        {bag.error}
      </p>
      {removed ? (
        <UndoNotice
          name={removed.productTitle}
          // Something the shop no longer has cannot be put back.
          onUndo={
            removed.variantId && removed.status === 'ok' ? () => void bag.undo(removed) : null
          }
        />
      ) : null}
      {cart === undefined ? (
        <RowsSkeleton label="Loading your bag…" rows={2} picture />
      ) : cart === null ? (
        <div className="flex flex-col items-start gap-3 py-6">
          <p>Your bag could not be loaded. Check your connection.</p>
          <Button onClick={() => void fetchCart()}>Try again</Button>
        </div>
      ) : cart.lines.length === 0 ? (
        <div className="flex animate-enter flex-col items-start gap-4 py-8">
          <p>Your bag is empty.</p>
          <Link
            to="/"
            onClick={onLeave}
            className={buttonVariants({ variant: 'secondary', size: 'lg' })}
          >
            Continue shopping
          </Link>
        </div>
      ) : (
        <ul ref={list} className="divide-y divide-border border-y border-border">
          {cart.lines.map((line) => (
            <Line key={line.id} line={line} bag={bag} onLeave={onLeave} />
          ))}
        </ul>
      )}
    </>
  );
}

/** The subtotal and the way to checkout; nothing while there is nothing to buy. */
export function BagTotal({ bag, onLeave }: { bag: Bag; onLeave?: () => void }) {
  const { cart } = bag;
  if (!cart || cart.lines.length === 0) return null;
  return (
    <div className="flex w-full flex-col gap-3">
      <p className="flex justify-between text-lg font-semibold">
        <span>Subtotal</span>
        <span
          aria-busy={bag.saving || undefined}
          className={`store-settling ${bag.saving ? 'is-waiting' : ''}`}
        >
          <Swap value={cart.subtotal.amount}>
            <Money value={cart.subtotal} />
          </Swap>
        </span>
      </p>
      {cart.discounts.length > 0 ? (
        <>
          <OfferLines offers={cart.discounts} />
          <p className="flex justify-between text-lg font-semibold">
            <span>After offers</span>
            <Money value={cart.total} />
          </p>
        </>
      ) : null}
      <p className="text-sm text-text-secondary">
        {cart.freeShipping ? 'Delivery is free.' : 'Delivery is added at checkout.'}
      </p>
      {cart.readyForCheckout ? (
        <Link
          to="/checkout"
          onClick={onLeave}
          className={buttonVariants({ variant: 'primary', size: 'lg' })}
        >
          Checkout
        </Link>
      ) : null}
    </div>
  );
}
