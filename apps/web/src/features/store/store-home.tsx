import type { StoreHome as HomeData } from '@storeforge/contracts';
import { EmptyState, buttonVariants } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { ProductGrid } from './product-card';
import { ProductImage } from './product-image';

/**
 * Storefront home: the fixed sections in a fixed order (hero, categories, newest products, one
 * collection fed by a category). The merchant cannot reorder or fill them yet.
 */
export function StoreHome({ storeName, home }: { storeName: string; home: HomeData | null }) {
  const first = home?.categories[0];
  const hasProducts = (home?.latest.length ?? 0) > 0;
  return (
    <div className="flex flex-col gap-12">
      <section className="flex max-w-160 flex-col items-start gap-3">
        <h1 className="text-2xl font-semibold lg:text-3xl">{storeName}</h1>
        <p className="text-text-secondary">
          {hasProducts
            ? 'See what is new in the shop.'
            : 'New arrivals will appear here once the shop adds its first products.'}
        </p>
        {hasProducts && first ? (
          <Link
            to="/c/$slug"
            params={{ slug: first.slug }}
            className={buttonVariants({
              variant: 'primary',
              size: 'lg',
              className: 'h-11 no-underline',
            })}
          >
            Shop {first.name}
          </Link>
        ) : null}
      </section>

      {home && home.categories.length > 0 ? (
        <section aria-labelledby="home-categories" className="flex flex-col gap-4">
          <h2 id="home-categories" className="text-xl font-semibold">
            Categories
          </h2>
          <ul className="flex snap-x gap-3 overflow-x-auto pb-1">
            {home.categories.map((c) => (
              <li key={c.slug} className="w-32 shrink-0 snap-start sm:w-44">
                <Link
                  to="/c/$slug"
                  params={{ slug: c.slug }}
                  className="flex flex-col gap-2 font-medium text-text-primary no-underline"
                >
                  <span className="block overflow-hidden rounded-lg border border-border">
                    <ProductImage image={c.image} alt="" sizes="(min-width: 640px) 176px, 128px" />
                  </span>
                  {c.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {hasProducts ? (
        <section aria-labelledby="home-latest" className="flex flex-col gap-4">
          <h2 id="home-latest" className="text-xl font-semibold">
            New arrivals
          </h2>
          <ProductGrid products={home!.latest} headingLevel={3} />
        </section>
      ) : (
        <EmptyState title="No products yet">
          This shop is getting ready. Check back soon, or contact the shop for orders in the
          meantime.
        </EmptyState>
      )}

      {home?.featured ? (
        <section aria-labelledby="home-featured" className="flex flex-col gap-4">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="home-featured" className="text-xl font-semibold">
              {home.featured.category.name}
            </h2>
            <Link to="/c/$slug" params={{ slug: home.featured.category.slug }}>
              See all
            </Link>
          </div>
          <ProductGrid products={home.featured.products} headingLevel={3} />
        </section>
      ) : null}
    </div>
  );
}
