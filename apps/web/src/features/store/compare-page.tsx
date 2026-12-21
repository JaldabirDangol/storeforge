/** Up to four products side by side. */
import type { StoreProduct } from '@storeforge/contracts';
import { Money } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { ProductImage } from './product-image';

const unique = (values: readonly string[]) => [...new Set(values)];

function priceOf(product: StoreProduct) {
  const prices = product.variants.map((v) => v.price);
  const cheapest = prices.reduce((a, b) => (b.amount < a.amount ? b : a));
  return (
    <>
      {prices.some((p) => p.amount !== cheapest.amount) ? 'From ' : ''}
      <Money value={cheapest} />
    </>
  );
}

export function CompareView({
  products,
  onRemove,
}: {
  products: readonly StoreProduct[];
  onRemove: (slug: string) => void;
}) {
  const rows: { name: string; value: (p: StoreProduct) => ReactNode }[] = [
    { name: 'Price', value: priceOf },
    {
      name: 'Availability',
      value: (p) => (p.variants.some((v) => v.inStock) ? 'In stock' : 'Sold out'),
    },
    { name: 'Brand', value: (p) => p.brand },
    {
      name: 'Rating',
      value: (p) =>
        p.reviews.summary ? `${p.reviews.summary.average} of 5 (${p.reviews.summary.count})` : null,
    },
    ...unique(products.flatMap((p) => p.options.map((o) => o.name))).map((name) => ({
      name,
      value: (p: StoreProduct) => p.options.find((o) => o.name === name)?.values.join(', '),
    })),
    ...unique(products.flatMap((p) => p.specifications.map((s) => s.name))).map((name) => ({
      name,
      value: (p: StoreProduct) =>
        p.specifications
          .filter((s) => s.name === name)
          .map((s) => s.value)
          .join(', '),
    })),
  ];
  const cell = 'border border-light-outline-variant p-sm text-left align-top';
  return (
    <div className="max-w-[1360px] mx-auto px-md md:px-xl py-2xl flex flex-col gap-xl">
      <h1 className="font-headline text-headline-lg">Compare products</h1>
      {products.length === 0 ? (
        <p className="font-body text-body-md">
          Nothing to compare yet. Choose “Compare” on up to four products.{' '}
          <Link to="/">Go to the home page</Link>
        </p>
      ) : (
        // Focusable so that a wide table can be scrolled with the keyboard.
        <div role="region" aria-label="Comparison table" tabIndex={0} className="overflow-x-auto">
          <table className="w-full table-fixed border-collapse font-body text-body-md min-w-[36rem]">
            <caption className="sr-only">Products side by side</caption>
            <thead>
              <tr>
                <td className={`${cell} w-32`} />
                {products.map((p) => (
                  <th key={p.slug} scope="col" className={cell}>
                    <div className="flex flex-col gap-sm">
                      <div className="aspect-square bg-light-surface-container-low overflow-hidden">
                        <ProductImage
                          image={p.images[0] ?? null}
                          alt=""
                          sizes="280px"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <Link to="/p/$slug" params={{ slug: p.slug }} className="font-title">
                        {p.title}
                      </Link>
                      <button
                        type="button"
                        aria-label={`Remove ${p.title}`}
                        onClick={() => onRemove(p.slug)}
                        className="press self-start min-h-11 px-md rounded-sm border border-light-outline-variant font-label text-label-md cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.name}>
                  <th scope="row" className={`${cell} font-label`}>
                    {row.name}
                  </th>
                  {products.map((p) => (
                    <td key={p.slug} className={`${cell} break-words`}>
                      {row.value(p) || <span aria-label="Not given">–</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
