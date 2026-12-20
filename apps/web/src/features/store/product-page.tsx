import type { StoreProduct, StoreVariant } from '@storeforge/contracts';
import { Money, formatMoney } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { Fragment, useState, type ReactNode } from 'react';
import { addCartItem } from './cart-client';
import { ListingCard, SWATCHES } from './listing-card';
import { ProductImage } from './product-image';
import { Reviews, Stars } from './reviews';

const GALLERY_SIZES = '(min-width: 1024px) 660px, 100vw';
const EYEBROW = 'font-mono text-mono-sm text-light-on-surface-variant uppercase tracking-wider';

/** Thumbnails beside the picture from 640 px, under it on phones. */
function Gallery({ product, off }: { product: StoreProduct; off: number }) {
  const [index, setIndex] = useState(0);
  const { images, title } = product;
  return (
    <div className="lg:col-span-7 flex flex-col-reverse sm:flex-row gap-md min-w-0">
      {images.length > 1 ? (
        <ul aria-label="Product pictures" className="flex flex-wrap sm:flex-col gap-sm shrink-0">
          {images.map((image, i) => (
            <li key={image.files[0]?.url ?? i}>
              <button
                type="button"
                aria-label={`Show picture ${i + 1}`}
                aria-current={i === index || undefined}
                onClick={() => setIndex(i)}
                className={`block w-20 aspect-[3/4] bg-light-surface-container-low overflow-hidden cursor-pointer ${
                  i === index
                    ? 'border-2 border-light-primary'
                    : 'border border-light-outline-variant hover:border-light-primary'
                }`}
              >
                <ProductImage image={image} alt="" sizes="80px" className="w-full h-full" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="relative flex-1 min-w-0 aspect-[3/4] bg-light-surface-container-low overflow-hidden">
        <ProductImage
          key={index}
          image={images[index] ?? null}
          alt={images.length > 1 ? `${title}, picture ${index + 1}` : title}
          sizes={GALLERY_SIZES}
          priority
          className="w-full h-full"
        />
        {off > 0 ? (
          <span className="absolute top-md left-md px-sm py-xs rounded-sm bg-light-secondary text-light-on-secondary font-mono text-mono-sm uppercase">
            {off}% off
          </span>
        ) : null}
      </div>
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
    <section
      aria-labelledby="delivery"
      className="bg-light-surface-container-low border border-light-outline-variant p-md flex flex-col gap-sm"
    >
      <h2
        id="delivery"
        className="font-title text-title-md text-light-on-surface pb-sm border-b border-light-outline-variant"
      >
        Delivery
      </h2>
      <ul className="flex flex-col gap-sm">
        {zones.flatMap((zone) =>
          zone.rates.map((rate) => (
            <li
              key={`${zone.name}:${rate.name}`}
              className="flex items-center justify-between gap-md"
            >
              <div>
                <p className="font-body text-body-md text-light-on-surface">
                  <span>{zone.name}</span> · {rate.name}
                </p>
                {zone.regions.length > 0 ? (
                  <p className="font-mono text-mono-sm text-light-on-surface-variant">
                    {zone.regions.join(', ')}
                  </p>
                ) : null}
              </div>
              <span className="font-mono text-mono-md tabular-nums shrink-0">
                {rate.price.amount === 0 ? 'Free' : <Money value={rate.price} />}
              </span>
            </li>
          )),
        )}
      </ul>
    </section>
  );
}

function Fold({ title, open, children }: { title: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="border-b border-light-outline-variant">
      <summary className="py-md cursor-pointer font-title text-title-md text-light-on-surface">
        {title}
      </summary>
      <div className="pb-md font-body text-body-md text-light-on-surface-variant">{children}</div>
    </details>
  );
}

/** Adds to the bag and says what happened. */
async function addToBag(variantId: string, quantity: number): Promise<string> {
  const cart = await addCartItem(variantId, quantity);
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
    <button
      type="button"
      disabled={soldOut || busy}
      onClick={onAdd}
      aria-describedby="add-to-bag-note"
      className="w-full h-full min-h-12 inline-flex items-center justify-center px-xl py-md bg-light-primary text-light-on-primary rounded-sm border border-light-primary hover:bg-light-primary-container cursor-pointer disabled:opacity-50 disabled:cursor-default font-label text-label-lg"
    >
      {soldOut ? 'Sold out' : 'Add to bag'}
    </button>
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
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState<{ variantId: string; message: string }>();
  const [selectedId, setSelectedId] = useState(
    () => (product.variants.find((v) => v.inStock) ?? product.variants[0]!).id,
  );
  const variant = product.variants.find((v) => v.id === selectedId) ?? product.variants[0]!;
  const { category } = product;
  const trail = category ? [category.parent, category].filter((c) => c !== null) : [];
  const off =
    variant.compareAtPrice && variant.compareAtPrice.amount > variant.price.amount
      ? Math.round((1 - variant.price.amount / variant.compareAtPrice.amount) * 100)
      : 0;
  // Stock is only told when it is low; otherwise the cart checks the number asked for.
  const most = variant.left ?? 10;
  const count = Math.min(quantity, most);

  const onAdd = () => {
    const variantId = variant.id;
    setBusy(true);
    void addToBag(variantId, count).then((message) => {
      setAdded({ variantId, message });
      setBusy(false);
    });
  };
  const crumb = 'font-mono text-mono-sm text-light-on-surface-variant hover:text-light-primary';
  const step =
    'w-10 h-12 flex items-center justify-center text-title-md text-light-on-surface hover:bg-light-surface-container-low cursor-pointer disabled:opacity-40';

  return (
    <div className="pb-20 md:pb-0">
      <div className="bg-light-surface-container-lowest border-b border-light-outline-variant">
        <nav
          aria-label="Breadcrumb"
          className="max-w-[1360px] mx-auto px-md md:px-xl py-md flex flex-wrap items-center gap-sm"
        >
          <Link to="/" className={crumb}>
            Home
          </Link>
          {trail.map((c) => (
            <Fragment key={c.slug}>
              <span className={crumb} aria-hidden="true">
                /
              </span>
              <Link to="/c/$slug" params={{ slug: c.slug }} className={crumb}>
                {c.name}
              </Link>
            </Fragment>
          ))}
          <span className={crumb} aria-hidden="true">
            /
          </span>
          <span className="font-mono text-mono-sm text-light-on-surface">{product.title}</span>
        </nav>
      </div>

      <section className="bg-light-surface-container-lowest border-b border-light-outline-variant">
        <div className="max-w-[1360px] mx-auto px-md md:px-xl py-2xl grid grid-cols-1 lg:grid-cols-12 gap-2xl items-start">
          <Gallery product={product} off={off} />
          <div className="lg:col-span-5 flex flex-col gap-lg min-w-0">
            <div className="flex items-center justify-between gap-md">
              <span className={EYEBROW}>{trail.map((c) => c.name).join(' · ')}</span>
              {product.reviews.summary ? (
                <a
                  href="#reviews"
                  className="flex items-center gap-xs font-mono text-mono-sm text-light-on-surface-variant"
                >
                  <Stars value={product.reviews.summary.average} />
                  {product.reviews.summary.average} ({product.reviews.summary.count}{' '}
                  {product.reviews.summary.count === 1 ? 'review' : 'reviews'})
                </a>
              ) : null}
            </div>
            <div className="flex flex-col gap-sm pb-lg border-b border-light-outline-variant">
              <h1 className="font-headline text-display-lg text-light-on-surface">
                {product.title}
              </h1>
              <div className="flex items-baseline gap-md">
                <span className="font-mono text-headline-md text-light-primary tabular-nums">
                  <Money value={variant.price} />
                </span>
                {off > 0 ? (
                  <s className="font-mono text-title-md text-light-on-surface-variant tabular-nums">
                    <span className="sr-only">Was </span>
                    {formatMoney(variant.compareAtPrice!)}
                  </s>
                ) : null}
              </div>
              <div className="flex items-center justify-between gap-md pt-xs">
                <p role="status" className="font-mono text-mono-sm text-light-primary">
                  {stockLine(variant)}
                </p>
                {returnsUrl ? (
                  <a
                    href={returnsUrl}
                    className="font-mono text-mono-sm text-light-secondary underline underline-offset-4"
                  >
                    Returns policy
                  </a>
                ) : null}
              </div>
            </div>

            {product.options.map((option, at) => {
              // Swatches only when every value is a colour that can be drawn.
              const swatched =
                /^colou?r$/i.test(option.name) &&
                option.values.every((v) => SWATCHES[v.toLowerCase()]);
              return (
                <fieldset key={option.name} className="flex flex-col gap-sm">
                  <legend className={`${EYEBROW} mb-sm`}>
                    {option.name}:{' '}
                    <span className="text-light-on-surface">{variant.values[at]}</span>
                  </legend>
                  <div className="flex flex-wrap gap-sm">
                    {option.values.map((value) => {
                      const target = pickVariant(product.variants, variant, at, value);
                      const selected = variant.values[at] === value;
                      const ring = selected ? 'ring-2 ring-light-primary ring-offset-2' : '';
                      return (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={selected}
                          aria-label={
                            swatched ? `${value}${target.inStock ? '' : ', sold out'}` : undefined
                          }
                          title={swatched ? value : undefined}
                          onClick={() => setSelectedId(target.id)}
                          style={
                            swatched
                              ? { backgroundColor: SWATCHES[value.toLowerCase()] }
                              : undefined
                          }
                          className={
                            swatched
                              ? `w-8 h-8 rounded-sm border border-light-outline-variant cursor-pointer ${ring} ${target.inStock ? '' : 'opacity-40'}`
                              : `min-h-11 min-w-14 px-md rounded-sm border font-label text-label-md cursor-pointer ${
                                  selected
                                    ? 'border-2 border-light-primary'
                                    : 'border-light-outline-variant'
                                } ${target.inStock ? '' : 'border-dashed text-light-on-surface-variant'}`
                          }
                        >
                          {swatched ? null : value}
                          {swatched || target.inStock ? null : (
                            <span className="block text-mono-sm">Sold out</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              );
            })}

            <div className="flex flex-col gap-sm">
              <div className="hidden md:flex items-stretch gap-sm">
                <div className="inline-flex items-center border border-light-outline-variant rounded-sm">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    disabled={count <= 1}
                    onClick={() => setQuantity(count - 1)}
                    className={step}
                  >
                    −
                  </button>
                  <span
                    aria-label="Quantity"
                    className="w-10 text-center font-mono text-mono-md tabular-nums"
                  >
                    {count}
                  </span>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    disabled={count >= most}
                    onClick={() => setQuantity(count + 1)}
                    className={step}
                  >
                    +
                  </button>
                </div>
                <div className="flex-1">
                  <AddToBag soldOut={!variant.inStock} busy={busy} onAdd={onAdd} />
                </div>
              </div>
              <p
                id="add-to-bag-note"
                aria-live="polite"
                className="font-mono text-mono-sm text-light-on-surface-variant"
              >
                {added?.variantId === variant.id ? added.message : ''}
              </p>
            </div>

            <Delivery zones={product.delivery} />

            {product.description ? (
              <div className="border-t border-light-outline-variant">
                <Fold title="Description" open>
                  {/* Plain text: React escapes it; line breaks are kept by CSS. */}
                  <p className="whitespace-pre-line">{product.description}</p>
                </Fold>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <Reviews slug={product.slug} reviews={product.reviews} />

      {product.related.length > 0 ? (
        <section aria-labelledby="related" className="max-w-[1360px] mx-auto px-md md:px-xl py-3xl">
          <div className="flex items-end justify-between gap-md mb-xl">
            <h2 id="related" className="font-headline text-headline-lg text-light-on-surface">
              More from this category
            </h2>
            {category ? (
              <Link
                to="/c/$slug"
                params={{ slug: category.slug }}
                className="font-label text-label-lg text-light-primary"
              >
                View all →
              </Link>
            ) : null}
          </div>
          <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-lg items-stretch">
            {product.related.slice(0, 3).map((card) => (
              <li key={card.slug}>
                <ListingCard card={card} eager={false} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Phones: the price and the bag button stay in reach. */}
      <div className="fixed inset-x-0 bottom-0 z-10 flex items-center gap-md border-t border-light-outline-variant bg-light-surface px-md py-sm md:hidden">
        <p className="shrink-0 font-mono text-mono-md">{formatMoney(variant.price)}</p>
        <div className="min-w-0 flex-1">
          {added?.variantId === variant.id ? (
            <p aria-hidden="true" className="mb-xs font-mono text-mono-sm">
              {added.message}
            </p>
          ) : null}
          <AddToBag soldOut={!variant.inStock} busy={busy} onAdd={onAdd} />
        </div>
      </div>
    </div>
  );
}
