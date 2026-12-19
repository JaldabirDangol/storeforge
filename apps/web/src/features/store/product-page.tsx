import type { StoreProduct, StoreVariant } from '@storeforge/contracts';
import { Breadcrumbs, Button, Money, formatMoney } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { addCartItem } from './cart-client';
import { ProductGrid } from './product-card';
import { ProductImage } from './product-image';

const GALLERY_SIZES = '(min-width: 1240px) 640px, (min-width: 768px) 50vw, 100vw';

/** Swipeable pictures with a counter on phones; thumbnails below from 1024 px. */
function Gallery({ product }: { product: StoreProduct }) {
  const strip = useRef<HTMLUListElement>(null);
  const [index, setIndex] = useState(0);
  const { images, title } = product;
  if (images.length === 0) {
    return (
      <div className="overflow-hidden rounded-lg border border-border">
        <ProductImage image={null} alt={title} sizes={GALLERY_SIZES} />
      </div>
    );
  }
  const show = (i: number) => {
    setIndex(i);
    const el = strip.current;
    el?.scrollTo?.({ left: i * el.clientWidth });
  };
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="relative -mx-4 sm:mx-0">
        <ul
          ref={strip}
          aria-label="Product pictures"
          tabIndex={0}
          onScroll={(e) => {
            const el = e.currentTarget;
            if (el.clientWidth) setIndex(Math.round(el.scrollLeft / el.clientWidth));
          }}
          className="flex snap-x snap-mandatory overflow-x-auto sm:rounded-lg"
        >
          {images.map((image, i) => (
            <li key={image.files[0]?.url ?? i} className="w-full shrink-0 snap-start">
              <ProductImage
                image={image}
                alt={`${title}, picture ${i + 1}`}
                sizes={GALLERY_SIZES}
                priority={i === 0}
              />
            </li>
          ))}
        </ul>
        {images.length > 1 ? (
          <p className="tabular absolute right-3 bottom-3 rounded-full bg-surface px-2 py-1 text-xs">
            {index + 1} / {images.length}
          </p>
        ) : null}
      </div>
      {images.length > 1 ? (
        <ul className="hidden flex-wrap gap-2 lg:flex">
          {images.map((image, i) => (
            <li key={image.files[0]?.url ?? i} className="w-18">
              <button
                type="button"
                aria-label={`Show picture ${i + 1}`}
                aria-current={i === index || undefined}
                onClick={() => show(i)}
                className="block w-full overflow-hidden rounded-md border-2 border-transparent aria-[current]:border-text-primary"
              >
                <ProductImage image={image} alt="" sizes="72px" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** The variant to show after picking `value` for option `at`: keeps the other choices if it can. */
export function pickVariant(
  variants: readonly StoreVariant[],
  current: StoreVariant,
  at: number,
  value: string,
): StoreVariant {
  const withValue = variants.filter((v) => v.values[at] === value);
  const score = (v: StoreVariant) =>
    v.values.filter((x, i) => i !== at && x === current.values[i]).length * 2 + (v.inStock ? 1 : 0);
  return withValue.sort((a, b) => score(b) - score(a))[0] ?? current;
}

function stockLine(v: StoreVariant): string {
  if (!v.inStock) return 'Sold out';
  return v.left === null ? 'In stock' : `Only ${v.left} left`;
}

function Delivery({ zones }: { zones: StoreProduct['delivery'] }) {
  if (zones.length === 0) return null;
  return (
    <section aria-labelledby="delivery" className="flex flex-col gap-2">
      <h2 id="delivery" className="text-lg font-semibold">
        Delivery
      </h2>
      <ul className="divide-y divide-border rounded-lg border border-border">
        {zones.map((zone) => (
          <li key={zone.name} className="flex flex-col gap-1 px-4 py-3 text-base">
            <p className="font-medium">{zone.name}</p>
            {zone.regions.length > 0 ? (
              <p className="text-sm text-text-secondary">{zone.regions.join(', ')}</p>
            ) : null}
            {zone.rates.map((rate) => (
              <p key={rate.name} className="flex justify-between gap-3">
                <span>{rate.name}</span>
                {rate.price.amount === 0 ? <span>Free</span> : <Money value={rate.price} />}
              </p>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Adds one unit and says what happened. */
async function addToBag(variantId: string): Promise<string> {
  const cart = await addCartItem(variantId);
  if (!cart) return 'Could not add to your bag. Try again.';
  const line = cart.lines.find((l) => l.variantId === variantId);
  if (line && line.status !== 'ok') return 'There is not enough stock for that many.';
  return `Added. Your bag has ${cart.itemCount} ${cart.itemCount === 1 ? 'item' : 'items'}.`;
}

function AddToBag({
  soldOut,
  busy,
  onAdd,
}: {
  soldOut: boolean;
  busy: boolean;
  onAdd: () => void;
}) {
  return (
    <Button
      variant="primary"
      size="lg"
      disabled={soldOut || busy}
      onClick={onAdd}
      aria-describedby="add-to-bag-note"
      className="h-13 w-full"
    >
      {soldOut ? 'Sold out' : 'Add to bag'}
    </Button>
  );
}

export function ProductView({
  product,
  returnsUrl,
}: {
  product: StoreProduct;
  returnsUrl: string | null;
}) {
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<{ variantId: string; message: string }>();
  const [selectedId, setSelectedId] = useState(
    () => (product.variants.find((v) => v.inStock) ?? product.variants[0]!).id,
  );
  const variant = product.variants.find((v) => v.id === selectedId) ?? product.variants[0]!;
  const { category } = product;

  const onAdd = () => {
    const variantId = variant.id;
    setBusy(true);
    void addToBag(variantId).then((message) => {
      setAdded({ variantId, message });
      setBusy(false);
    });
  };
  return (
    <div className="flex flex-col gap-10 pb-20 md:pb-0">
      <Breadcrumbs
        items={[
          { label: 'Home', link: <Link to="/">Home</Link> },
          ...(category
            ? [category.parent, category]
                .filter((c) => c !== null)
                .map((c) => ({
                  label: c.name,
                  link: (
                    <Link to="/c/$slug" params={{ slug: c.slug }}>
                      {c.name}
                    </Link>
                  ),
                }))
            : []),
          { label: product.title },
        ]}
      />
      <div className="grid gap-6 md:grid-cols-2 md:items-start lg:gap-10">
        <Gallery product={product} />
        <div className="flex min-w-0 flex-col gap-5 lg:sticky lg:top-6">
          <h1 className="text-2xl font-semibold">{product.title}</h1>
          <p className="text-xl font-semibold">
            <Money value={variant.price} compareAt={variant.compareAtPrice} />
          </p>
          {returnsUrl ? (
            <p className="text-base">
              <a href={returnsUrl}>Returns policy</a>
            </p>
          ) : null}
          {product.options.map((option, at) => (
            <fieldset key={option.name} className="flex flex-col">
              <legend className="mb-2 text-base">
                <span className="font-semibold">{option.name}:</span> {variant.values[at]}
              </legend>
              <div className="flex flex-wrap gap-2">
                {option.values.map((value) => {
                  const target = pickVariant(product.variants, variant, at, value);
                  const selected = variant.values[at] === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setSelectedId(target.id)}
                      className={`flex min-h-11 min-w-14 flex-col items-center justify-center rounded-md border px-4 text-base ${
                        selected ? 'border-2 border-text-primary' : 'border-border-strong'
                      } ${target.inStock ? '' : 'border-dashed text-text-muted'}`}
                    >
                      {value}
                      {target.inStock ? null : <span className="text-xs">Sold out</span>}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ))}
          <p role="status" className="text-base font-medium">
            {stockLine(variant)}
          </p>
          <div className="flex flex-col gap-2">
            <div className="hidden md:block">
              <AddToBag soldOut={!variant.inStock} busy={busy} onAdd={onAdd} />
            </div>
            <p id="add-to-bag-note" aria-live="polite" className="text-sm text-text-secondary">
              {added?.variantId === variant.id ? added.message : 'Checkout is not open yet.'}
            </p>
          </div>
          <Delivery zones={product.delivery} />
          {product.description ? (
            <section aria-labelledby="description" className="flex flex-col gap-2">
              <h2 id="description" className="text-lg font-semibold">
                Description
              </h2>
              {/* Plain text: React escapes it; line breaks are kept by CSS. */}
              <p className="whitespace-pre-line text-text-secondary">{product.description}</p>
            </section>
          ) : null}
        </div>
      </div>

      {product.related.length > 0 ? (
        <section aria-labelledby="related" className="flex flex-col gap-4">
          <h2 id="related" className="text-xl font-semibold">
            More from this category
          </h2>
          <ProductGrid products={product.related} headingLevel={3} />
        </section>
      ) : null}

      {/* Phones: the price and the bag button stay in reach. */}
      <div className="fixed inset-x-0 bottom-0 z-10 flex items-center gap-4 border-t border-border bg-surface px-4 py-3 md:hidden">
        <p className="shrink-0 text-base font-semibold">{formatMoney(variant.price)}</p>
        <div className="min-w-0 flex-1">
          {added?.variantId === variant.id ? (
            <p aria-hidden="true" className="mb-1 text-sm text-text-secondary">
              {added.message}
            </p>
          ) : null}
          <AddToBag soldOut={!variant.inStock} busy={busy} onAdd={onAdd} />
        </div>
      </div>
    </div>
  );
}
