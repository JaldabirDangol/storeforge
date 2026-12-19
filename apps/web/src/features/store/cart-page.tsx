import type { Cart, CartLine } from '@storeforge/contracts';
import { Button, Money, buttonVariants } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { fetchCart, removeCartItem, setCartQuantity } from './cart-client';

function lineNote(line: CartLine): string | null {
  if (line.status === 'unavailable') return 'No longer available. Remove it to continue.';
  if (line.status === 'out_of_stock') return 'Out of stock. Remove it to continue.';
  if (line.status === 'insufficient_stock') return `Only ${line.availableQuantity} left.`;
  return null;
}

function Line({
  line,
  busy,
  onChange,
}: {
  line: CartLine;
  busy: boolean;
  onChange: (request: () => Promise<Cart | null>) => void;
}) {
  const note = lineNote(line);
  const fixed = line.status === 'unavailable' || line.status === 'out_of_stock';
  return (
    <li className="flex gap-4 py-4">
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
          <Link to="/p/$slug" params={{ slug: line.productSlug }} className="font-medium">
            {line.productTitle}
          </Link>
        ) : (
          <span className="font-medium">{line.productTitle}</span>
        )}
        {line.variantLabel ? (
          <span className="text-sm text-text-secondary">{line.variantLabel}</span>
        ) : null}
        {note ? <p className="text-sm font-medium">{note}</p> : null}
        <div className="flex flex-wrap items-center gap-2">
          {fixed ? null : (
            <>
              <Button
                aria-label={`One fewer ${line.productTitle}`}
                disabled={busy || line.quantity <= 1}
                onClick={() => onChange(() => setCartQuantity(line.id, line.quantity - 1))}
              >
                −
              </Button>
              <span className="min-w-6 text-center tabular">{line.quantity}</span>
              <Button
                aria-label={`One more ${line.productTitle}`}
                disabled={busy || line.status !== 'ok'}
                onClick={() => onChange(() => setCartQuantity(line.id, line.quantity + 1))}
              >
                +
              </Button>
            </>
          )}
          <Button
            aria-label={`Remove ${line.productTitle}`}
            disabled={busy}
            onClick={() => onChange(() => removeCartItem(line.id))}
          >
            Remove
          </Button>
        </div>
      </div>
      {line.lineTotal ? (
        <span className="shrink-0 font-semibold">
          <Money value={line.lineTotal} />
        </span>
      ) : null}
    </li>
  );
}

export function CartPage() {
  const [cart, setCart] = useState<Cart | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void fetchCart().then(setCart);
  }, []);

  const change = (request: () => Promise<Cart | null>) => {
    setBusy(true);
    setError('');
    void request().then((next) => {
      if (next) setCart(next);
      else setError('Could not update your bag. Try again.');
      setBusy(false);
    });
  };

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">Your bag</h1>
      <p aria-live="polite" className="text-sm">
        {error}
      </p>
      {cart === undefined ? (
        <p>Loading your bag…</p>
      ) : cart === null ? (
        <p>Your bag could not be loaded. Reload the page to try again.</p>
      ) : cart.lines.length === 0 ? (
        <p>
          Your bag is empty. <Link to="/">Continue shopping</Link>
        </p>
      ) : (
        <>
          <ul className="divide-y divide-border border-y border-border">
            {cart.lines.map((line) => (
              <Line key={line.id} line={line} busy={busy} onChange={change} />
            ))}
          </ul>
          <p className="flex justify-between text-lg font-semibold">
            <span>Subtotal</span>
            <Money value={cart.subtotal} />
          </p>
          <p className="text-sm text-text-secondary">Delivery is added at checkout.</p>
          {cart.readyForCheckout ? (
            <Link to="/checkout" className={buttonVariants({ variant: 'primary', size: 'lg' })}>
              Checkout
            </Link>
          ) : null}
        </>
      )}
    </div>
  );
}
