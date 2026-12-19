import type { StoreProductCard } from '@storeforge/contracts';
import { Money } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { ProductImage } from './product-image';

const CARD_SIZES =
  '(min-width: 1240px) 290px, (min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw';

export function ProductCard({
  product,
  priority = false,
  headingLevel = 2,
}: {
  product: StoreProductCard;
  priority?: boolean;
  headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  return (
    <Link
      to="/p/$slug"
      params={{ slug: product.slug }}
      className="flex h-full flex-col gap-2 text-text-primary no-underline"
    >
      <span className="block overflow-hidden bg-surface-sunken">
        {/* The link text names the product already. */}
        <ProductImage
          image={product.image}
          alt=""
          sizes={CARD_SIZES}
          priority={priority}
          className="aspect-3/4 w-full"
        />
      </span>
      <div className="flex flex-1 flex-col gap-1 border-b border-border pt-1 pb-3 sm:flex-row sm:justify-between sm:gap-3">
        {/* Product names stay in the body face; heading faces are for page headings. */}
        <Heading data-card-title className="text-base font-semibold">
          {product.title}
        </Heading>
        <p className="text-base sm:text-right">
          {product.priceVaries ? <span className="text-text-secondary">From </span> : null}
          <Money value={product.priceFrom} compareAt={product.compareAtPrice} />
        </p>
      </div>
      {product.inStock ? null : <p className="text-sm text-text-secondary">Sold out</p>}
    </Link>
  );
}

/** Two across on phones, three from 640 px, four from 1024 px. */
export function ProductGrid({
  products,
  headingLevel,
  eager = 0,
}: {
  products: readonly StoreProductCard[];
  headingLevel?: 2 | 3;
  /** How many of the first cards are above the fold. */
  eager?: number;
}) {
  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-8 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-4">
      {products.map((p, i) => (
        <li key={p.slug}>
          <ProductCard product={p} priority={i < eager} headingLevel={headingLevel ?? 2} />
        </li>
      ))}
    </ul>
  );
}
