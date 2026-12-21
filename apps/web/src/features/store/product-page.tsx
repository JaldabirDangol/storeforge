import type { StoreProduct, StoreVariant } from '@storeforge/contracts';
import { SaleNote } from './offers';
import { Money, Spinner, Swap, formatMoney } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { track } from './activity';
import { BagLink } from './bag-link';
import { addCartItem } from './cart-client';
import { CompareToggle } from './compare-bar';
import { ListingCard, SWATCHES } from './listing-card';
import { ProductImage } from './product-image';
import { Recommended } from './recommendations';
import { Questions } from './questions';
import { Reviews, Stars } from './reviews';

const GALLERY_SIZES = '(min-width: 1024px) 660px, 100vw';
const EYEBROW = 'font-mono text-mono-sm text-light-on-surface-variant uppercase tracking-wider';

/** Thumbnails beside the picture from 640 px, under it on phones. */
function Gallery({ product, off }: { product: StoreProduct; off: number }) {
  const { images, title } = product;
  const [index, setIndex] = useState(0);
  /** The picture on screen: the last chosen one whose file has arrived. */
  const [shown, setShown] = useState(0);
  /** Pictures asked for so far; the rest are not downloaded. */
  const [wanted, setWanted] = useState<readonly number[]>([0]);
  const settled = useRef(new Set([0]));
  const chosen = useRef(0);
  const looked = useRef(false);

  const prepare = (i: number) => setWanted((all) => (all.includes(i) ? all : [...all, i]));
  function choose(i: number) {
    if (!looked.current) track({ type: 'gallery', product: product.slug });
    looked.current = true;
    chosen.current = i;
    setIndex(i);
    prepare(i);
    if (settled.current.has(i)) setShown(i);
  }
  function onSettled(i: number) {
    settled.current.add(i);
    if (chosen.current === i) setShown(i);
  }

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
                onClick={() => choose(i)}
                onPointerEnter={() => prepare(i)}
                onFocus={() => prepare(i)}
                className="store-choice is-picture relative block w-20 aspect-[3/4] border border-light-outline-variant bg-light-surface-container-low overflow-hidden cursor-pointer"
              >
                <ProductImage image={image} alt="" sizes="80px" className="w-full h-full" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <Zoom
        picture={index}
        name={title}
        available={images.length > 0}
        onSwipe={(step) => {
          const next = index + step;
          if (next >= 0 && next < images.length) choose(next);
        }}
        badge={
          off > 0 ? (
            <span className="absolute z-10 top-md left-md px-sm py-xs rounded-sm bg-light-secondary text-light-on-secondary font-mono text-mono-sm uppercase pointer-events-none">
              <Swap value={off}>{off}% off</Swap>
            </span>
          ) : null
        }
      >
        {(zoomed) =>
          images.length === 0 ? (
            <ProductImage image={null} alt="" sizes={GALLERY_SIZES} className="w-full h-full" />
          ) : (
            wanted.map((i) => (
              <div
                key={i}
                className="store-shot"
                data-shown={i === shown || undefined}
                aria-hidden={i !== shown || undefined}
              >
                <ProductImage
                  image={images[i]!}
                  alt={images.length > 1 ? `${title}, picture ${i + 1}` : title}
                  // Enlarged, the browser picks a file with enough detail.
                  sizes={zoomed && i === shown ? '1600px' : GALLERY_SIZES}
                  priority
                  className="w-full h-full"
                  onSettled={() => onSettled(i)}
                />
              </div>
            ))
          )
        }
      </Zoom>
    </div>
  );
}

const clamp = (n: number) => Math.min(100, Math.max(0, n));

/**
 * The picture's frame. A click or the button enlarges it; then the pointer, a finger or the arrow
 * keys move over it. The position is written straight to the element, so React does not render
 * on every move.
 */
function Zoom({
  picture,
  name,
  available,
  onSwipe,
  badge,
  children,
}: {
  /** Which picture is chosen: a new one starts at its normal size. */
  picture: number;
  name: string;
  available: boolean;
  onSwipe: (step: 1 | -1) => void;
  badge: ReactNode;
  children: (zoomed: boolean) => ReactNode;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const at = useRef({ x: 50, y: 50 });
  const press = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const [last, setLast] = useState(picture);
  if (last !== picture) {
    setLast(picture);
    setZoomed(false);
  }

  function look(x: number, y: number) {
    at.current = { x: clamp(x), y: clamp(y) };
    frame.current?.style.setProperty('--zoom-x', `${at.current.x}%`);
    frame.current?.style.setProperty('--zoom-y', `${at.current.y}%`);
  }
  function lookAt(event: PointerEvent) {
    const box = frame.current!.getBoundingClientRect();
    look(
      ((event.clientX - box.left) / box.width) * 100,
      ((event.clientY - box.top) / box.height) * 100,
    );
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const from = press.current;
    if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > 8) from.moved = true;
    if (!zoomed) return;
    if (event.pointerType === 'mouse') lookAt(event);
    else if (from) {
      // A finger drags the picture, so it moves the other way.
      look(at.current.x - event.movementX / 2, at.current.y - event.movementY / 2);
    }
  }
  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    const from = press.current;
    press.current = null;
    if (!from || !available) return;
    const dx = event.clientX - from.x;
    if (!from.moved) {
      if (!zoomed) lookAt(event);
      setZoomed(!zoomed);
    } else if (!zoomed && event.pointerType !== 'mouse' && Math.abs(dx) > 48) {
      onSwipe(dx < 0 ? 1 : -1);
    }
  }
  function onKeyDown(event: KeyboardEvent) {
    if (!zoomed) return;
    const { x, y } = at.current;
    if (event.key === 'Escape') setZoomed(false);
    else if (event.key === 'ArrowLeft') look(x - 15, y);
    else if (event.key === 'ArrowRight') look(x + 15, y);
    else if (event.key === 'ArrowUp') look(x, y - 15);
    else if (event.key === 'ArrowDown') look(x, y + 15);
    else return;
    event.preventDefault();
  }

  return (
    <div className="relative flex-1 min-w-0 aspect-[3/4] bg-light-surface-container-low overflow-hidden">
      <div
        ref={frame}
        className="store-zoom absolute inset-0 select-none"
        data-zoomed={zoomed || undefined}
        onPointerDown={(e) => {
          if (e.button === 0) press.current = { x: e.clientX, y: e.clientY, moved: false };
        }}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (press.current = null)}
        onDragStart={(e) => e.preventDefault()}
      >
        <div className="store-shots">{children(zoomed)}</div>
      </div>
      {badge}
      {available ? (
        <button
          type="button"
          aria-pressed={zoomed}
          aria-label={`Enlarge ${name}`}
          title={zoomed ? 'Arrow keys move, Escape closes' : undefined}
          onClick={() => {
            look(50, 50);
            setZoomed(!zoomed);
          }}
          onKeyDown={onKeyDown}
          className="press absolute z-10 bottom-md right-md flex h-11 w-11 items-center justify-center rounded-sm border border-light-outline-variant hover:border-light-primary bg-light-surface-container-lowest text-light-on-surface cursor-pointer"
        >
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="6.5" />
            <path d="M16 16l4.5 4.5M8.5 11h5" />
            <path
              d="M11 8.5v5"
              className={`transition-opacity duration-(--motion-duration-press) ${zoomed ? 'opacity-0' : ''}`}
            />
          </svg>
        </button>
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
    <details open={open} className="store-fold border-b border-light-outline-variant">
      <summary className="py-md cursor-pointer font-title text-title-md text-light-on-surface">
        {title}
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </summary>
      <div className="pb-md font-body text-body-md text-light-on-surface-variant">{children}</div>
    </details>
  );
}

const PLAYERS = { youtube: 'YouTube', vimeo: 'Vimeo' };

/** The player is fetched only when asked for, so looking at a product tells the host nothing. */
function ProductVideo({
  video,
  title,
}: {
  video: NonNullable<StoreProduct['video']>;
  title: string;
}) {
  const [playing, setPlaying] = useState(false);
  return (
    <div className="aspect-video w-full bg-light-surface-container-low">
      {playing ? (
        <iframe
          src={`${video.embedUrl}?autoplay=1`}
          title={`Video of ${title}`}
          className="h-full w-full border-0"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
          referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : (
        <button
          type="button"
          onClick={() => setPlaying(true)}
          className="press h-full w-full flex flex-col items-center justify-center gap-xs border border-light-outline-variant cursor-pointer font-label text-label-lg text-light-on-surface"
        >
          Play video
          <span className="font-mono text-mono-sm text-light-on-surface-variant">
            Loads from {PLAYERS[video.provider]}
          </span>
        </button>
      )}
    </div>
  );
}

/** Adds to the bag and says what happened. */
async function addToBag(
  variantId: string,
  quantity: number,
): Promise<{ ok: boolean; message: string }> {
  const cart = await addCartItem(variantId, quantity);
  if (!cart) return { ok: false, message: 'Could not add to your bag. Try again.' };
  const line = cart.lines.find((l) => l.variantId === variantId);
  if (line && line.status !== 'ok') {
    return { ok: false, message: 'There is not enough stock for that many.' };
  }
  const items = cart.itemCount === 1 ? 'item' : 'items';
  return { ok: true, message: `Added. Your bag has ${cart.itemCount} ${items}.` };
}

function AddToBag({
  soldOut,
  state,
  onAdd,
}: {
  soldOut: boolean;
  state: 'idle' | 'adding' | 'added';
  onAdd: () => void;
}) {
  const label = soldOut ? 'Sold out' : state === 'added' ? 'Added' : 'Add to bag';
  return (
    <button
      type="button"
      disabled={soldOut}
      // Not `disabled` while adding: that would take the keyboard's place away.
      aria-busy={state === 'adding' || undefined}
      onClick={onAdd}
      aria-describedby="add-to-bag-note"
      className="press relative w-full h-full min-h-12 inline-flex items-center justify-center px-xl py-md bg-light-primary text-light-on-primary rounded-sm border border-light-primary hover:bg-light-primary-container cursor-pointer aria-busy:cursor-progress disabled:opacity-50 disabled:cursor-default font-label text-label-lg"
    >
      {state === 'adding' ? <Spinner className="absolute left-4" /> : null}
      <Swap value={label} className="inline-flex items-center gap-sm">
        {state === 'added' ? (
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path className="store-draw" pathLength={1} d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        ) : null}
        {label}
      </Swap>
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
  const [adding, setAdding] = useState<'idle' | 'adding' | 'added'>('idle');
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState<{ variantId: string; ok: boolean; message: string }>();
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

  useEffect(() => track({ type: 'product_view', product: product.slug }), [product.slug]);

  // The button says it was added, then offers to add again.
  useEffect(() => {
    if (adding !== 'added') return;
    const timer = setTimeout(() => setAdding('idle'), 2000);
    return () => clearTimeout(timer);
  }, [adding]);

  const onAdd = () => {
    if (adding === 'adding') return;
    const variantId = variant.id;
    setAdding('adding');
    void addToBag(variantId, count).then((result) => {
      setAdded({ variantId, ...result });
      setAdding(result.ok ? 'added' : 'idle');
    });
  };
  const note = added?.variantId === variant.id ? added : null;
  const crumb =
    'ease-state font-mono text-mono-sm text-light-on-surface-variant hover:text-light-primary';
  const step =
    'ease-state w-10 h-12 flex items-center justify-center text-title-md text-light-on-surface hover:bg-light-surface-container-low cursor-pointer disabled:opacity-40';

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
          <div className="lg:col-span-5 lg:sticky lg:top-24 flex flex-col gap-lg min-w-0">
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
                  <Swap value={variant.price.amount}>
                    <Money value={variant.price} />
                  </Swap>
                </span>
                {off > 0 ? (
                  <s className="font-mono text-title-md text-light-on-surface-variant tabular-nums">
                    <span className="sr-only">Was </span>
                    {formatMoney(variant.compareAtPrice!)}
                  </s>
                ) : null}
              </div>
              {variant.sale ? <SaleNote sale={variant.sale} /> : null}
              <div className="flex items-center justify-between gap-md pt-xs">
                <p role="status" className="font-mono text-mono-sm text-light-primary">
                  <Swap value={stockLine(variant)}>{stockLine(variant)}</Swap>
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
                      return (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={selected}
                          aria-label={
                            swatched ? `${value}${target.inStock ? '' : ', sold out'}` : undefined
                          }
                          title={swatched ? value : undefined}
                          onClick={() => {
                            if (target.id !== variant.id) {
                              track({ type: 'variant_select', variantId: target.id });
                            }
                            setSelectedId(target.id);
                          }}
                          style={
                            swatched
                              ? { backgroundColor: SWATCHES[value.toLowerCase()] }
                              : undefined
                          }
                          className={
                            swatched
                              ? `store-choice is-swatch relative w-8 h-8 rounded-sm border border-light-outline-variant cursor-pointer ${target.inStock ? '' : 'is-out opacity-40'}`
                              : `store-choice relative min-h-11 min-w-14 px-md rounded-sm border border-light-outline-variant font-label text-label-md cursor-pointer ${
                                  target.inStock
                                    ? ''
                                    : 'is-out border-dashed text-light-on-surface-variant'
                                }`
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
                    <Swap value={count}>{count}</Swap>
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
                  <AddToBag soldOut={!variant.inStock} state={adding} onAdd={onAdd} />
                </div>
              </div>
              <div className="flex min-h-6 flex-wrap items-center gap-sm font-mono text-mono-sm text-light-on-surface-variant">
                <p
                  id="add-to-bag-note"
                  aria-live="polite"
                  className={note && !note.ok ? 'text-light-error' : undefined}
                >
                  <Swap value={note?.message}>{note?.message}</Swap>
                </p>
                {note?.ok ? (
                  <BagLink className="press animate-enter text-light-secondary underline underline-offset-4">
                    View bag
                  </BagLink>
                ) : null}
              </div>
            </div>

            <CompareToggle slug={product.slug} />

            <Delivery zones={product.delivery} />

            {product.description || product.specifications?.length || product.video ? (
              <div className="border-t border-light-outline-variant">
                {product.description ? (
                  <Fold title="Description" open>
                    {/* Plain text: React escapes it; line breaks are kept by CSS. */}
                    <p className="whitespace-pre-line">{product.description}</p>
                  </Fold>
                ) : null}
                {product.specifications?.length ? (
                  <Fold title="Specifications" open>
                    <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-x-md gap-y-xs">
                      {product.specifications.map((spec, i) => (
                        <Fragment key={i}>
                          <dt className="text-light-on-surface">{spec.name}</dt>
                          <dd className="break-words">{spec.value}</dd>
                        </Fragment>
                      ))}
                    </dl>
                  </Fold>
                ) : null}
                {product.video ? (
                  <Fold title="Video" open>
                    <ProductVideo video={product.video} title={product.title} />
                  </Fold>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <Reviews slug={product.slug} reviews={product.reviews} />
      <Questions slug={product.slug} />

      {product.related.length > 0 ? (
        <section aria-labelledby="related" className="max-w-[1360px] mx-auto px-md md:px-xl py-3xl">
          <div className="flex items-end justify-between gap-md mb-xl">
            <h2 id="related" className="font-headline text-headline-lg text-light-on-surface">
              Similar products
            </h2>
            {category ? (
              <Link
                to="/c/$slug"
                params={{ slug: category.slug }}
                className="ease-state font-label text-label-lg text-light-primary hover:text-light-secondary"
              >
                View all →
              </Link>
            ) : null}
          </div>
          <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-lg items-stretch">
            {product.related.map((card) => (
              <li key={card.slug}>
                <ListingCard card={card} eager={false} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="max-w-[1360px] mx-auto px-md md:px-xl">
        <Recommended placement="product" products={[product.slug]} />
      </div>

      {/* Phones: the price and the bag button stay in reach. */}
      <div className="fixed inset-x-0 bottom-0 z-10 flex items-center gap-md border-t border-light-outline-variant bg-light-surface px-md py-sm md:hidden">
        <p className="shrink-0 font-mono text-mono-md">
          <Swap value={variant.price.amount}>{formatMoney(variant.price)}</Swap>
        </p>
        <div className="min-w-0 flex-1">
          {note ? (
            <p aria-hidden="true" className="mb-xs animate-enter font-mono text-mono-sm">
              {note.message}
            </p>
          ) : null}
          <AddToBag soldOut={!variant.inStock} state={adding} onAdd={onAdd} />
        </div>
      </div>
    </div>
  );
}
