/**
 * The storefront home, laid out as in the Stitch design and filled from the store's catalog:
 * hero, categories, newest products and one collection fed by a category.
 */
import type { StoreHome as HomeData, StoreListingCard } from '@storeforge/contracts';
import { Link } from '@tanstack/react-router';
import { ListingCard } from './listing-card';
import { ProductImage } from './product-image';
import { Recommended } from './recommendations';

const EYEBROW = 'font-mono text-mono-sm text-light-secondary uppercase tracking-wider';
const SECTION = 'max-w-[1360px] mx-auto px-md md:px-xl py-3xl';

function Heading({ id, eyebrow, title }: { id: string; eyebrow: string; title: string }) {
  return (
    <div>
      <span className={EYEBROW}>{eyebrow}</span>
      <h2 id={id} className="font-headline text-headline-lg text-light-on-surface mt-xs">
        {title}
      </h2>
    </div>
  );
}

function Cards({ products }: { products: readonly StoreListingCard[] }) {
  return (
    <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-lg items-stretch">
      {products.map((card) => (
        <li key={card.slug}>
          <ListingCard card={card} eager={false} picture="aspect-[5/4]" />
        </li>
      ))}
    </ul>
  );
}

export function StoreHome({ storeName, home }: { storeName: string; home: HomeData | null }) {
  const first = home?.categories[0];
  const hasProducts = (home?.latest.length ?? 0) > 0;
  const heroImage = home?.latest.find((p) => p.image)?.image ?? null;
  return (
    <>
      <section className="relative flex min-h-[520px] items-end bg-light-primary">
        {heroImage ? (
          <>
            <ProductImage
              image={heroImage}
              alt=""
              sizes="100vw"
              priority
              className="absolute inset-0 h-full w-full"
            />
            <span aria-hidden="true" className="absolute inset-0 bg-light-primary/70" />
          </>
        ) : null}
        <div className="relative w-full max-w-[1360px] mx-auto px-md md:px-xl py-3xl text-light-on-primary">
          <div className="flex max-w-2xl flex-col items-start gap-md">
            <h1 className="font-headline text-display-lg">{storeName}</h1>
            <p className="font-body text-body-lg">
              {hasProducts
                ? 'See what is new in the shop.'
                : 'New arrivals will appear here once the shop adds its first products.'}
            </p>
            {hasProducts && first ? (
              <Link
                to="/c/$slug"
                params={{ slug: first.slug }}
                className="press inline-flex px-xl py-md rounded-sm bg-light-surface-container-lowest text-light-primary font-label text-label-lg no-underline"
              >
                Shop {first.name}
              </Link>
            ) : null}
          </div>
        </div>
      </section>

      {home && home.categories.length > 0 ? (
        <section aria-labelledby="home-categories" className={`${SECTION} flex flex-col gap-xl`}>
          <Heading id="home-categories" eyebrow="Departments" title="Browse by category" />
          <ul className="grid grid-cols-2 lg:grid-cols-4 gap-lg">
            {home.categories.map((c) => (
              <li key={c.slug}>
                <Link
                  to="/c/$slug"
                  params={{ slug: c.slug }}
                  className="store-card flex h-full flex-col bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface no-underline"
                >
                  <span className="block overflow-hidden">
                    <ProductImage
                      image={c.image}
                      alt=""
                      sizes="(min-width: 1024px) 320px, 50vw"
                      className="aspect-[4/3] w-full"
                    />
                  </span>
                  <span className="flex items-center justify-between gap-sm p-md font-title text-title-md">
                    {c.name}
                    <span aria-hidden="true" className="store-arrow">
                      →
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {hasProducts ? (
        <section
          aria-labelledby="home-latest"
          className="bg-light-surface-container-low border-y border-light-outline-variant"
        >
          <div className={`${SECTION} flex flex-col gap-xl`}>
            <Heading id="home-latest" eyebrow="Just in" title="New arrivals" />
            <Cards products={home!.latest.slice(0, 6)} />
          </div>
        </section>
      ) : (
        <section aria-labelledby="home-empty" className={`${SECTION} text-center`}>
          <h2 id="home-empty" className="font-title text-title-md">
            No products yet
          </h2>
          <p className="font-body text-body-md text-light-on-surface-variant">
            This shop is getting ready. Check back soon, or contact the shop for orders in the
            meantime.
          </p>
        </section>
      )}

      {home?.featured ? (
        <section aria-labelledby="home-featured" className={`${SECTION} flex flex-col gap-xl`}>
          <div className="flex items-end justify-between gap-md">
            <Heading
              id="home-featured"
              eyebrow="Collection spotlight"
              title={home.featured.category.name}
            />
            <Link
              to="/c/$slug"
              params={{ slug: home.featured.category.slug }}
              className="ease-state font-label text-label-lg text-light-primary hover:text-light-secondary"
            >
              See all
            </Link>
          </div>
          <Cards products={home.featured.products.slice(0, 3)} />
        </section>
      ) : null}

      {hasProducts ? (
        <div className="max-w-[1360px] mx-auto px-md md:px-xl">
          <Recommended placement="home" />
        </div>
      ) : null}
    </>
  );
}
