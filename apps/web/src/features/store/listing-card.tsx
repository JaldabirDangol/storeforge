/** The Stitch "Product Card (Refined)", used wherever the storefront lists products. */
import type { StoreListingCard } from '@storeforge/contracts';
import { DealNotes, SaleNote } from './offers';
import { Money, Spinner, formatMoney } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { addCartItem } from './cart-client';
import { CompareButton } from './compare-bar';
import { ProductImage } from './product-image';
import { toggleWishlist, useWishlist } from './wishlist-client';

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

const ICON = {
  viewBox: '0 0 24 24',
  width: 18,
  height: 18,
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

/** A two-word finish such as "Deep Indigo" is drawn with its base colour. */
export const swatchColour = (value: string) => SWATCHES[value.toLowerCase().split(' ').pop()!];

export function ListingCard({
  card,
  eager,
  compact = false,
  picture = 'aspect-square',
}: {
  card: StoreListingCard;
  eager: boolean;
  /** A shorter card for long lists: a wider picture, and only what helps to compare. */
  compact?: boolean;
  /** The picture's shape on a full card. */
  picture?: string;
}) {
  const [state, setState] = useState<'idle' | 'adding' | 'added' | 'failed'>('idle');
  const off =
    card.compareAtPrice && card.compareAtPrice.amount > card.priceFrom.amount
      ? Math.round((1 - card.priceFrom.amount / card.compareAtPrice.amount) * 100)
      : 0;
  const saved = useWishlist().includes(card.slug);
  const [justSaved, setJustSaved] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const colour = card.options.find((o) => /^colou?r$/i.test(o.name));
  // Swatches only when every colour can be drawn; otherwise the names are listed.
  const swatches = colour?.values.every(swatchColour) ? colour.values.slice(0, 5) : [];
  const finish = picked ?? swatches[0];
  // Whatever the product is sold by (size, storage, weight, ...), named. Colours drawn as
  // swatches below are left out, and a product with no options shows its description instead.
  const details = card.options
    .filter((o) => o !== colour || swatches.length === 0)
    .slice(0, 3)
    .map(({ name, values }) => {
      const more = values.length > 4 ? ` +${values.length - 4}` : '';
      return `${name}: ${values.slice(0, 4).join(', ')}${more}`;
    });
  const label = card.brand ?? card.subcategory;
  const action =
    'press store-icon-button w-9 h-9 flex items-center justify-center rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:border-light-primary no-underline cursor-pointer';

  // The tick has said it; the button offers the bag again.
  useEffect(() => {
    if (state !== 'added') return;
    const timer = setTimeout(() => setState('idle'), 2000);
    return () => clearTimeout(timer);
  }, [state]);

  const bag = (
    <svg {...ICON}>
      {state === 'added' ? (
        <path className="store-draw" pathLength={1} d="M5 12.5l4.5 4.5L19 7.5" />
      ) : (
        <path d="M6 8h12l1 12H5L6 8zM9 8V7a3 3 0 0 1 6 0v1" />
      )}
    </svg>
  );

  async function add(variantId: string) {
    if (state === 'adding') return;
    setState('adding');
    setState((await addCartItem(variantId)) ? 'added' : 'failed');
  }

  return (
    <article className="store-card flex flex-col h-full bg-light-surface-container-lowest border border-light-outline-variant">
      <div className="relative">
        <Link
          to="/p/$slug"
          params={{ slug: card.slug }}
          tabIndex={-1}
          aria-hidden="true"
          className={`relative block ${compact ? 'aspect-[4/3]' : picture} w-full bg-light-surface-container-low overflow-hidden`}
        >
          <ProductImage
            image={card.image}
            alt=""
            sizes="(min-width: 1280px) 310px, (min-width: 640px) 33vw, 100vw"
            priority={eager}
            className="w-full h-full object-cover"
          />
          {off > 0 ? (
            <span className="absolute top-md left-md px-sm py-xs rounded-sm bg-light-secondary text-light-on-secondary font-mono text-mono-sm uppercase tracking-wide">
              {off}% off
            </span>
          ) : null}
        </Link>
        <div className="absolute top-md right-md flex flex-col gap-xs">
          <button
            type="button"
            aria-pressed={saved}
            aria-label={`Save ${card.title} to wishlist`}
            onClick={() => {
              setJustSaved(!saved);
              toggleWishlist(card.slug);
            }}
            className={action}
          >
            <svg
              {...ICON}
              className={`transition-[color,fill-opacity] duration-(--motion-duration-press) ${
                saved ? 'text-light-secondary' : ''
              } ${saved && justSaved ? 'store-pop' : ''}`}
              fill="currentColor"
              fillOpacity={saved ? 1 : 0}
            >
              <path d="M12 20s-8-4.6-8-10.4A4.4 4.4 0 0 1 12 7a4.4 4.4 0 0 1 8 2.6C20 15.4 12 20 12 20z" />
            </svg>
          </button>
          {card.quickAddVariantId ? (
            <button
              type="button"
              aria-busy={state === 'adding' || undefined}
              aria-label={`Add ${card.title} to bag`}
              onClick={() => void add(card.quickAddVariantId!)}
              className={action}
            >
              {state === 'adding' ? <Spinner /> : bag}
            </button>
          ) : card.inStock ? (
            // There is more than one version, so it is chosen on the product's own page.
            <Link
              to="/p/$slug"
              params={{ slug: card.slug }}
              aria-label={`Choose options for ${card.title}`}
              className={action}
            >
              {bag}
            </Link>
          ) : null}
          <CompareButton slug={card.slug} title={card.title} className={action} />
          <span role="status" className="sr-only">
            {state === 'added' ? 'Added to bag' : state === 'failed' ? 'Could not add to bag' : ''}
          </span>
        </div>
        {state === 'failed' ? (
          <span
            aria-hidden="true"
            className="absolute bottom-md right-md animate-enter px-sm py-xs rounded-sm bg-light-primary text-light-on-primary font-mono text-mono-sm"
          >
            Try again
          </span>
        ) : null}
      </div>
      <div className={`flex flex-col flex-1 ${compact ? 'p-sm gap-sm' : 'p-md gap-md'}`}>
        {label || card.rating ? (
          <div className="flex items-center justify-between gap-sm">
            <span className={LABEL}>{label}</span>
            {card.rating ? (
              <span className="shrink-0 font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                <span className="text-light-secondary" aria-hidden="true">
                  ★{' '}
                </span>
                <span className="sr-only">Rated </span>
                {card.rating.average} ({card.rating.count})
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="flex items-start justify-between gap-md">
          <div className="flex flex-col gap-xs min-w-0">
            <h3 className="font-title text-title-md text-light-on-surface">
              <Link
                to="/p/$slug"
                params={{ slug: card.slug }}
                className="ease-state text-light-on-surface no-underline hover:text-light-secondary"
              >
                {card.title}
              </Link>
            </h3>
            {(compact ? [] : details).map((line) => (
              <p key={line} className="font-body text-body-md text-light-on-surface-variant">
                {line}
              </p>
            ))}
            {!compact && card.options.length === 0 && card.summary ? (
              <p className="line-clamp-2 font-body text-body-md text-light-on-surface-variant">
                {card.summary}
              </p>
            ) : null}
          </div>
          <p className="shrink-0 text-right font-mono tabular-nums">
            <span className="block text-mono-md text-light-primary">
              {card.priceVaries ? 'From ' : ''}
              <Money value={card.priceFrom} />
            </span>
            {off > 0 ? (
              <s className="block text-mono-sm text-light-on-surface-variant">
                <span className="sr-only">Was </span>
                {formatMoney(card.compareAtPrice!)}
              </s>
            ) : null}
          </p>
        </div>
        {card.sale ? <SaleNote sale={card.sale} /> : null}
        <DealNotes deals={card.deals} />

        {/* A short card drops the row when there is neither a colour to pick nor bad news. */}
        <div
          className={`mt-auto flex items-center justify-between gap-sm border-t border-light-outline-variant pt-sm ${
            compact && swatches.length === 0 && card.inStock ? 'sr-only' : ''
          }`}
        >
          <div className="flex items-center gap-sm min-w-0">
            {swatches.length > 0 ? (
              <>
                <div className="flex items-center" role="group" aria-label="Colours">
                  {swatches.map((v) => (
                    <button
                      key={v}
                      type="button"
                      aria-label={v}
                      aria-pressed={v === finish}
                      onClick={() => setPicked(v)}
                      className="flex h-6 w-6 items-center justify-center bg-transparent border-0 p-0 cursor-pointer"
                    >
                      <span
                        aria-hidden="true"
                        className={`ease-state h-3.5 w-3.5 rounded-sm border ${v === finish ? 'border-light-primary ring-1 ring-light-primary ring-offset-1' : 'border-light-outline-variant'}`}
                        style={{ backgroundColor: swatchColour(v) }}
                      />
                    </button>
                  ))}
                </div>
                {compact ? null : (
                  <span className="truncate font-mono text-mono-sm text-light-on-surface-variant">
                    {finish}
                  </span>
                )}
              </>
            ) : null}
          </div>
          {/* "In stock" is still read out on a short card; only "Sold out" is shown. */}
          <span
            className={
              compact && card.inStock
                ? 'sr-only'
                : 'inline-flex shrink-0 items-center gap-xs py-xs font-mono text-mono-sm text-light-primary'
            }
          >
            {card.inStock ? (
              <svg
                viewBox="0 0 24 24"
                width="14"
                height="14"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
                className="text-light-secondary"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="M8 12l3 3 5-6" />
              </svg>
            ) : null}
            {card.inStock ? 'In stock' : 'Sold out'}
          </span>
        </div>
      </div>
    </article>
  );
}
