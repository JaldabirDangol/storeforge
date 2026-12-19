import type { StoreSearchPage } from '@storeforge/contracts';
import { Link } from '@tanstack/react-router';
import type { FormEvent } from 'react';
import type { StoreLink } from '../../server/storefront';
import { parseListingSearch, type ListingSearch } from './listing';
import { PagedGrid, SortSelect, type ListingPage, type OnSearchChange } from './listing-view';

export function SearchView({
  page,
  search,
  categories,
  onSearchChange,
  loadMore,
}: {
  page: StoreSearchPage;
  search: ListingSearch;
  categories: readonly StoreLink[];
  onSearchChange: OnSearchChange;
  loadMore: (cursor: string) => Promise<ListingPage | null>;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = new FormData(event.currentTarget).get('q');
    onSearchChange(parseListingSearch({ q, sort: search.sort }));
  }
  return (
    <div className="max-w-[1360px] mx-auto px-md md:px-xl py-2xl flex flex-col gap-xl">
      <h1 className="font-headline text-display-lg text-light-on-surface">Search</h1>
      {/* A plain GET form, so search works before JavaScript loads. */}
      <form role="search" action="/search" onSubmit={submit} className="flex max-w-2xl gap-sm">
        <input
          key={search.q ?? ''}
          type="search"
          name="q"
          defaultValue={search.q ?? ''}
          aria-label="Search products"
          placeholder="Search products"
          maxLength={100}
          enterKeyHint="search"
          className="min-w-0 flex-1 px-md py-sm bg-light-surface-container-lowest border border-light-outline-variant rounded-sm font-body text-body-md text-light-on-surface"
        />
        <button
          type="submit"
          className="px-lg py-sm bg-light-primary text-light-on-primary rounded-sm border border-light-primary font-label text-label-lg cursor-pointer"
        >
          Search
        </button>
      </form>
      {search.q ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-md pb-md border-b border-light-outline-variant">
            <p role="status" className="font-mono text-mono-sm text-light-on-surface-variant">
              {page.total} {page.total === 1 ? 'result' : 'results'} for “{search.q}”
            </p>
            {page.total > 1 ? <SortSelect search={search} onChange={onSearchChange} /> : null}
          </div>
          {page.data.length > 0 ? (
            <PagedGrid
              key={JSON.stringify(search)}
              first={page}
              path="/search"
              search={search}
              loadMore={loadMore}
            />
          ) : (
            <div className="flex flex-col items-center gap-sm py-2xl text-center">
              <h2 className="font-title text-title-md">Nothing found</h2>
              <p className="font-body text-body-md text-light-on-surface-variant">
                Check the spelling, or try a shorter word.
              </p>
              {categories.length > 0 ? (
                <ul className="flex flex-wrap justify-center gap-md">
                  {categories.map((c) => (
                    <li key={c.href}>
                      <a href={c.href} className="font-label text-label-lg text-light-secondary">
                        {c.label}
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <Link to="/">Go to the home page</Link>
              )}
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
