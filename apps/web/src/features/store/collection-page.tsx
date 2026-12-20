import type { StoreCollectionPage } from '@storeforge/contracts';
import { ListingCard } from './listing-card';

/** A hand-picked group of products, in the merchant's order. */
export function CollectionView({ page }: { page: StoreCollectionPage }) {
  const { collection, data } = page;
  return (
    <div className="max-w-[1360px] mx-auto px-md md:px-xl py-2xl flex flex-col gap-xl">
      <div className="flex flex-col gap-xs pb-md border-b border-light-outline-variant">
        <h1 className="font-headline text-display-lg text-light-on-surface">{collection.name}</h1>
        {collection.description ? (
          <p className="max-w-2xl font-body text-body-lg text-light-on-surface-variant">
            {collection.description}
          </p>
        ) : null}
      </div>
      {data.length > 0 ? (
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-lg items-stretch">
          {data.map((card, i) => (
            <li key={card.slug}>
              <ListingCard card={card} eager={i < 4} compact />
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-2xl text-center font-body text-body-md text-light-on-surface-variant">
          There is nothing in this collection yet. Check back soon.
        </p>
      )}
    </div>
  );
}
