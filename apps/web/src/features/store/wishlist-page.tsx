/** The products saved in this browser, with their price and stock as they are now. */
import type { StoreProduct } from '@storeforge/contracts';
import { formatMoney, leave, useListMotion } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { CardsSkeleton } from './loading';
import { ProductImage } from './product-image';
import { Recommended } from './recommendations';
import { UndoNotice } from './undo-notice';
import { toggleWishlist, useWishlist } from './wishlist-client';

/** `null` for a product the store no longer sells. */
async function load(slug: string): Promise<StoreProduct | null> {
  const res = await fetch(`/api/v1/store/products/${encodeURIComponent(slug)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`product ${res.status}`);
  return (await res.json()) as StoreProduct;
}

function Item({ product, onRemove }: { product: StoreProduct; onRemove: () => void }) {
  const card = useRef<HTMLElement>(null);
  const cheapest = product.variants.reduce((a, v) => (v.price.amount < a.price.amount ? v : a));
  const varies = product.variants.some((v) => v.price.amount !== cheapest.price.amount);
  return (
    <article
      ref={card}
      className="store-card flex h-full flex-col bg-light-surface-container-lowest border border-light-outline-variant"
    >
      <Link
        to="/p/$slug"
        params={{ slug: product.slug }}
        tabIndex={-1}
        aria-hidden="true"
        className="block aspect-square w-full overflow-hidden bg-light-surface-container-low"
      >
        <ProductImage
          image={product.images[0] ?? null}
          alt=""
          sizes="(min-width: 1024px) 420px, (min-width: 640px) 50vw, 100vw"
          className="w-full h-full object-cover"
        />
      </Link>
      <div className="flex flex-1 flex-col gap-sm p-md">
        <div className="flex items-start justify-between gap-md">
          <h2 className="font-title text-title-md">
            <Link
              to="/p/$slug"
              params={{ slug: product.slug }}
              className="ease-state text-light-on-surface no-underline hover:text-light-secondary"
            >
              {product.title}
            </Link>
          </h2>
          <span className="shrink-0 font-mono text-mono-md text-light-primary tabular-nums">
            {varies ? 'From ' : ''}
            {formatMoney(cheapest.price)}
          </span>
        </div>
        <span className="font-mono text-mono-sm text-light-on-surface-variant">
          {product.variants.some((v) => v.inStock) ? 'In stock' : 'Sold out'}
        </span>
        <button
          type="button"
          aria-label={`Remove ${product.title} from wishlist`}
          onClick={() => leave(card.current, onRemove)}
          className="press mt-auto w-full min-h-11 py-sm rounded-sm border border-light-outline-variant hover:border-light-primary bg-light-surface-container-low font-label text-label-md cursor-pointer"
        >
          Remove
        </button>
      </div>
    </article>
  );
}

export function WishlistView() {
  const slugs = useWishlist();
  const [loaded, setLoaded] = useState<ReadonlyMap<string, StoreProduct | null>>(new Map());
  const [failed, setFailed] = useState(false);
  const [removed, setRemoved] = useState<StoreProduct | null>(null);
  const list = useListMotion<HTMLUListElement>();

  useEffect(() => {
    const missing = slugs.filter((s) => !loaded.has(s));
    if (missing.length === 0 || failed) return;
    let stale = false;
    Promise.all(missing.map(async (s) => [s, await load(s)] as const)).then(
      (found) => !stale && setLoaded((m) => new Map([...m, ...found])),
      () => !stale && setFailed(true),
    );
    return () => {
      stale = true;
    };
  }, [slugs, loaded, failed]);

  const products = slugs.flatMap((s) => loaded.get(s) ?? []);
  const waiting = slugs.some((s) => !loaded.has(s));

  return (
    <section className="max-w-[1360px] mx-auto px-md md:px-xl py-2xl flex flex-col gap-xl">
      <div className="flex flex-col gap-xs">
        <h1 className="font-headline text-display-lg text-light-on-surface">Wishlist</h1>
        <p className="font-body text-body-md text-light-on-surface-variant">
          Saved in this browser. Sign in to keep it on your account.
        </p>
      </div>
      {removed ? (
        <UndoNotice
          name={removed.title}
          onUndo={() => {
            toggleWishlist(removed.slug);
            setRemoved(null);
          }}
        />
      ) : null}
      {failed ? (
        <div role="alert" className="flex animate-enter flex-col items-start gap-md">
          <p className="font-body text-body-md">
            Your wishlist could not be loaded. Check your connection.
          </p>
          <button
            type="button"
            onClick={() => setFailed(false)}
            className="press min-h-11 px-lg py-sm rounded-sm border border-light-outline-variant hover:border-light-primary font-label text-label-lg cursor-pointer"
          >
            Try again
          </button>
        </div>
      ) : waiting ? (
        <CardsSkeleton label="Loading your wishlist…" cards={Math.min(slugs.length, 6)} />
      ) : products.length === 0 ? (
        <p className="animate-enter font-body text-body-md">
          Nothing saved yet. Use the heart on a product to keep it here.{' '}
          <Link to="/" className="text-light-secondary underline">
            Continue shopping
          </Link>
        </p>
      ) : (
        <ul
          ref={list}
          className="relative grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-lg items-stretch"
        >
          {products.map((product) => (
            <li key={product.slug}>
              <Item
                product={product}
                onRemove={() => {
                  toggleWishlist(product.slug);
                  setRemoved(product);
                }}
              />
            </li>
          ))}
        </ul>
      )}
      {waiting ? null : <Recommended placement="wishlist" products={slugs} />}
    </section>
  );
}
