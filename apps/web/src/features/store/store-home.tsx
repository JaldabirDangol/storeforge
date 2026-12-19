import type { StoreHome as HomeData } from '@storeforge/contracts';
import { EmptyState } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { ProductGrid } from './product-card';
import { ProductImage } from './product-image';

/** Runs a section to both edges of the window, outside the shell's centred column. */
const BLEED = 'relative left-1/2 w-screen -translate-x-1/2';

function SectionHeading({
  id,
  eyebrow,
  title,
  children,
}: {
  id: string;
  eyebrow: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-end justify-between gap-4 border-b border-border pb-5">
      <div className="flex flex-col gap-2">
        <p className="store-eyebrow text-(--store-rust)">{eyebrow}</p>
        <h2 id={id} className="text-2xl font-medium tracking-tight lg:text-3xl">
          {title}
        </h2>
      </div>
      {children}
    </div>
  );
}

/**
 * Storefront home: the fixed sections in a fixed order (hero, categories, newest products, one
 * collection fed by a category). The merchant cannot reorder or fill them yet.
 */
export function StoreHome({ storeName, home }: { storeName: string; home: HomeData | null }) {
  const first = home?.categories[0];
  const hasProducts = (home?.latest.length ?? 0) > 0;
  const heroImage = home?.latest.find((p) => p.image)?.image ?? null;
  return (
    <div className="-mt-8 flex flex-col gap-16 sm:-mt-12 lg:gap-20">
      <section className={`${BLEED} flex min-h-110 items-end bg-(--store-ink) lg:min-h-145`}>
        {heroImage ? (
          <>
            <ProductImage
              image={heroImage}
              alt=""
              sizes="100vw"
              priority
              className="absolute inset-0 h-full w-full"
            />
            <span
              aria-hidden="true"
              className="absolute inset-0 bg-linear-to-r from-(--store-ink) via-(--store-ink)/80 to-(--store-ink)/10"
            />
          </>
        ) : null}
        <div className="relative mx-auto w-full max-w-310 px-4 py-12 text-white sm:px-6 lg:px-8 lg:py-16">
          <div className="flex max-w-145 flex-col items-start gap-5">
            <h1 className="text-3xl font-medium tracking-tight lg:text-6xl/[1.1]">{storeName}</h1>
            <p className="max-w-100 text-md text-white/85">
              {hasProducts
                ? 'See what is new in the shop.'
                : 'New arrivals will appear here once the shop adds its first products.'}
            </p>
            {hasProducts && first ? (
              <Link
                to="/c/$slug"
                params={{ slug: first.slug }}
                className="inline-flex h-13 items-center rounded-sm bg-white px-8 text-base font-semibold text-(--store-ink) no-underline hover:bg-white/90"
              >
                Shop {first.name}
              </Link>
            ) : null}
          </div>
        </div>
      </section>

      {home && home.categories.length > 0 ? (
        <section aria-labelledby="home-categories" className="flex flex-col gap-8">
          <SectionHeading id="home-categories" eyebrow="Departments" title="Browse by category" />
          <ul className="grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-6">
            {home.categories.map((c, i) => (
              <li key={c.slug} className={i < 2 ? 'lg:col-span-3' : 'lg:col-span-2'}>
                <Link
                  to="/c/$slug"
                  params={{ slug: c.slug }}
                  className="group flex h-full flex-col border border-border bg-surface-raised text-text-primary no-underline"
                >
                  <span className="block overflow-hidden">
                    <ProductImage
                      image={c.image}
                      alt=""
                      sizes="(min-width: 1024px) 600px, 50vw"
                      className="aspect-4/3 w-full transition-transform duration-400 ease-out group-hover:scale-103 motion-reduce:transition-none"
                    />
                  </span>
                  <span className="flex items-center justify-between gap-3 border-t border-border p-3 font-semibold sm:p-5">
                    {c.name}
                    <span aria-hidden="true">&rarr;</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {hasProducts ? (
        <section aria-labelledby="home-latest" className="flex flex-col gap-8">
          <SectionHeading id="home-latest" eyebrow="Just in" title="New arrivals" />
          <ProductGrid products={home!.latest} headingLevel={3} />
        </section>
      ) : (
        <EmptyState title="No products yet">
          This shop is getting ready. Check back soon, or contact the shop for orders in the
          meantime.
        </EmptyState>
      )}

      {home?.featured ? (
        <section aria-labelledby="home-featured" className="flex flex-col gap-8">
          <SectionHeading
            id="home-featured"
            eyebrow="Collection spotlight"
            title={home.featured.category.name}
          >
            <Link
              to="/c/$slug"
              params={{ slug: home.featured.category.slug }}
              className="text-base font-semibold text-text-primary"
            >
              See all
            </Link>
          </SectionHeading>
          <ProductGrid products={home.featured.products} headingLevel={3} />
        </section>
      ) : null}
    </div>
  );
}
