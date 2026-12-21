/**
 * The storefront home, laid out as in the Stitch design and filled from the store's catalog:
 * the sections the merchant arranged, in their order.
 */
import type {
  StoreHome as HomeData,
  StoreHomeSection,
  StoreListingCard,
} from '@storeforge/contracts';
import { Countdown } from './offers';
import { Link } from '@tanstack/react-router';
import { Fragment } from 'react';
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

/** The standard layout, for when the home data could not be loaded. */
const FALLBACK: StoreHomeSection[] = [{ id: 'hero', type: 'hero', title: null, text: null }];

export function StoreHome({ storeName, home }: { storeName: string; home: HomeData | null }) {
  const first = home?.categories[0];
  const hasProducts = (home?.latest.length ?? 0) > 0;
  const heroImage = home?.latest.find((p) => p.image)?.image ?? null;

  function render(section: StoreHomeSection) {
    const headingId = `home-${section.id}`;
    switch (section.type) {
      case 'hero': {
        const { title, text } = section;
        return (
          <section
            data-home-hero
            className="relative flex min-h-[520px] items-end bg-light-primary"
          >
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
                <h1 className="font-headline text-display-lg">{title ?? storeName}</h1>
                <p className="font-body text-body-lg">
                  {text ??
                    (hasProducts
                      ? 'See what is new in the shop.'
                      : 'New arrivals will appear here once the shop adds its first products.')}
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
        );
      }
      case 'categories':
        return home && home.categories.length > 0 ? (
          <section aria-labelledby={headingId} className={`${SECTION} flex flex-col gap-xl`}>
            <Heading
              id={headingId}
              eyebrow="Departments"
              title={section.title ?? 'Browse by category'}
            />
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
        ) : null;
      case 'latest':
        return hasProducts ? (
          <section
            aria-labelledby={headingId}
            className="bg-light-surface-container-low border-y border-light-outline-variant"
          >
            <div className={`${SECTION} flex flex-col gap-xl`}>
              <Heading id={headingId} eyebrow="Just in" title={section.title ?? 'New arrivals'} />
              <Cards products={home!.latest.slice(0, 6)} />
            </div>
          </section>
        ) : null;
      case 'products':
        return (
          <section aria-labelledby={headingId} className={`${SECTION} flex flex-col gap-xl`}>
            <div className="flex items-end justify-between gap-md">
              <Heading
                id={headingId}
                eyebrow="Collection spotlight"
                title={section.title ?? section.category.name}
              />
              <Link
                to="/c/$slug"
                params={{ slug: section.category.slug }}
                className="ease-state font-label text-label-lg text-light-primary hover:text-light-secondary"
              >
                See all
              </Link>
            </div>
            <Cards products={section.products.slice(0, 3)} />
          </section>
        );
      case 'collection':
        return (
          <section aria-labelledby={headingId} className={`${SECTION} flex flex-col gap-xl`}>
            <div className="flex items-end justify-between gap-md">
              <Heading
                id={headingId}
                eyebrow="Collection"
                title={section.title ?? section.collection.name}
              />
              <Link
                to="/collections/$slug"
                params={{ slug: section.collection.slug }}
                className="ease-state font-label text-label-lg text-light-primary hover:text-light-secondary"
              >
                See all
              </Link>
            </div>
            <Cards products={section.products.slice(0, 4)} />
          </section>
        );
      case 'sale':
        return (
          <section aria-labelledby={headingId} className={`${SECTION} flex flex-col gap-xl`}>
            <Heading id={headingId} eyebrow="Limited time" title={section.title ?? 'Flash sale'} />
            {section.sales.map((sale) => (
              <div key={`${sale.name}-${sale.endsAt}`} className="flex flex-col gap-md">
                <p className="flex flex-wrap items-baseline gap-md font-title text-title-md">
                  <span>{sale.name}</span>
                  <span className="font-mono text-mono-md text-light-secondary">
                    <Countdown endsAt={sale.endsAt} />
                    {sale.remaining === null ? null : ` · ${sale.remaining} left`}
                  </span>
                </p>
                <Cards products={sale.products.slice(0, 4)} />
              </div>
            ))}
          </section>
        );
      case 'banner':
        return (
          <section aria-labelledby={headingId} className={SECTION}>
            <div
              data-home-banner
              className="flex flex-col items-center gap-md rounded-sm bg-light-primary px-md py-3xl text-center text-light-on-primary"
            >
              <h2 id={headingId} className="font-headline text-headline-lg">
                {section.title}
              </h2>
              {section.text ? <p className="font-body text-body-lg">{section.text}</p> : null}
              {section.href ? (
                <a
                  href={section.href}
                  className="press inline-flex px-xl py-md rounded-sm bg-light-surface-container-lowest text-light-primary font-label text-label-lg no-underline"
                >
                  {section.linkLabel ?? 'See more'}
                </a>
              ) : null}
            </div>
          </section>
        );
      case 'text':
        return (
          <section
            aria-label={section.title ?? 'About the shop'}
            className={`${SECTION} flex flex-col items-center gap-md text-center`}
          >
            {section.title ? (
              <h2 className="font-headline text-headline-lg text-light-on-surface">
                {section.title}
              </h2>
            ) : null}
            <p className="max-w-2xl whitespace-pre-line font-body text-body-lg text-light-on-surface-variant">
              {section.body}
            </p>
          </section>
        );
    }
  }

  const sections = home?.sections ?? FALLBACK;
  return (
    <>
      {/* Without a hero the page still needs its one top heading. */}
      {sections.some((s) => s.type === 'hero') ? null : <h1 className="sr-only">{storeName}</h1>}
      <div data-home-sections>
        {sections.map((section) => (
          <Fragment key={section.id}>{render(section)}</Fragment>
        ))}
      </div>

      {hasProducts ? null : (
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

      {hasProducts ? (
        <div className="max-w-[1360px] mx-auto px-md md:px-xl">
          <Recommended placement="home" />
        </div>
      ) : null}
    </>
  );
}
