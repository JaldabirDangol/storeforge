/** A product card as designed in Stitch, for category pages and "More from this category". */
import type { StoreListingCard } from '@storeforge/contracts';
import { Money, formatMoney } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { addCartItem } from './cart-client';
import { ProductImage } from './product-image';

const LABEL = 'font-mono text-mono-sm text-light-on-surface-variant uppercase tracking-wider';

/** Colour names a swatch can be drawn for; other values are listed as text. */
export const SWATCHES: Record<string, string> = {
  black: '#1c1c1c',
  white: '#ffffff',
  grey: '#8a8a8a',
  gray: '#8a8a8a',
  red: '#b3261e',
  maroon: '#6d1f2c',
  blue: '#2b5797',
  navy: '#041534',
  green: '#3f6b4a',
  olive: '#6b6b3a',
  yellow: '#e0b93a',
  orange: '#d3742f',
  pink: '#d98ca0',
  purple: '#6a4c93',
  brown: '#6f4a32',
  beige: '#d9c9a8',
  cream: '#f1e9d6',
  sand: '#d2bc94',
  rust: '#96472c',
  indigo: '#2c3670',
};

export function ListingCard({ card, eager }: { card: StoreListingCard; eager: boolean }) {
  const [state, setState] = useState<'idle' | 'adding' | 'added' | 'failed'>('idle');
  const off =
    card.compareAtPrice && card.compareAtPrice.amount > card.priceFrom.amount
      ? Math.round((1 - card.priceFrom.amount / card.compareAtPrice.amount) * 100)
      : 0;
  const colour = card.options.find((o) => /^colou?r$/i.test(o.name));
  const swatches = (colour?.values ?? []).filter((v) => SWATCHES[v.toLowerCase()]).slice(0, 5);
  const detail = card.options.map((o) => o.values.slice(0, 4).join(', ')).join(' · ');
  const label = card.brand ?? card.subcategory;
  const action =
    'px-md py-xs rounded-sm bg-light-surface-container-low hover:bg-light-primary text-light-on-surface hover:text-light-on-primary border border-light-outline-variant font-label text-label-md cursor-pointer';

  async function add(variantId: string) {
    setState('adding');
    setState((await addCartItem(variantId)) ? 'added' : 'failed');
  }

  return (
    <article className="group flex flex-col h-full bg-light-surface-container-lowest border border-light-outline-variant hover:border-light-primary">
      <Link
        to="/p/$slug"
        params={{ slug: card.slug }}
        tabIndex={-1}
        aria-hidden="true"
        className="relative block aspect-[3/4] w-full bg-light-surface-container-low overflow-hidden"
      >
        <ProductImage
          image={card.image}
          alt=""
          sizes="(min-width: 1280px) 240px, (min-width: 640px) 33vw, 100vw"
          priority={eager}
          className="w-full h-full object-cover"
        />
        {off > 0 ? (
          <span className="absolute top-md left-md px-sm py-xs rounded-sm bg-light-secondary text-light-on-secondary font-mono text-mono-sm uppercase">
            {off}% off
          </span>
        ) : null}
      </Link>
      <div className="p-md flex flex-col flex-1 justify-between gap-md">
        <div className="flex flex-col gap-xs">
          {label ? <span className={LABEL}>{label}</span> : null}
          <div className="flex items-start justify-between gap-sm">
            <h3 className="font-title text-title-md text-light-on-surface">
              <Link
                to="/p/$slug"
                params={{ slug: card.slug }}
                className="text-light-on-surface no-underline hover:text-light-secondary"
              >
                {card.title}
              </Link>
            </h3>
            <p className="font-mono text-mono-md tabular-nums shrink-0 flex flex-col items-end">
              <span className={off > 0 ? 'text-light-secondary' : 'text-light-on-surface'}>
                {card.priceVaries ? 'From ' : ''}
                <Money value={card.priceFrom} />
              </span>
              {off > 0 ? (
                <s className="text-light-on-surface-variant">
                  <span className="sr-only">Was </span>
                  {formatMoney(card.compareAtPrice!)}
                </s>
              ) : null}
            </p>
          </div>
          {detail ? (
            <p className="font-body text-body-md text-light-on-surface-variant">{detail}</p>
          ) : null}
        </div>
        <div className="pt-sm flex items-center justify-between gap-sm border-t border-light-outline-variant">
          {card.rating ? (
            <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
              <span className="text-light-secondary" aria-hidden="true">
                ★{' '}
              </span>
              <span className="sr-only">Rated </span>
              {card.rating.average} ({card.rating.count})
            </span>
          ) : swatches.length > 0 ? (
            <span className="flex items-center gap-xs">
              {swatches.map((v) => (
                <span
                  key={v}
                  title={v}
                  className="w-3 h-3 rounded-sm border border-light-outline-variant"
                  style={{ backgroundColor: SWATCHES[v.toLowerCase()] }}
                />
              ))}
            </span>
          ) : (
            <span className="font-mono text-mono-sm text-light-on-surface-variant">
              {card.inStock ? 'In stock' : 'Sold out'}
            </span>
          )}
          {card.quickAddVariantId ? (
            <button
              type="button"
              disabled={state === 'adding'}
              aria-label={`Quick add ${card.title}`}
              onClick={() => void add(card.quickAddVariantId!)}
              className={action}
            >
              <span aria-live="polite">
                {state === 'added' ? 'Added' : state === 'failed' ? 'Try again' : '+ Quick Add'}
              </span>
            </button>
          ) : card.inStock ? (
            <Link to="/p/$slug" params={{ slug: card.slug }} className={action}>
              Choose options
            </Link>
          ) : null}
        </div>
      </div>
    </article>
  );
}
