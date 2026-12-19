import type { StoreSearchPage } from '@storeforge/contracts';
import { Button, EmptyState } from '@storeforge/ui';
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
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Search</h1>
      {/* A plain GET form, so search works before JavaScript loads. */}
      <form role="search" action="/search" onSubmit={submit} className="flex max-w-160 gap-2">
        <input
          key={search.q ?? ''}
          type="search"
          name="q"
          defaultValue={search.q ?? ''}
          aria-label="Search products"
          placeholder="Search products"
          maxLength={100}
          enterKeyHint="search"
          className="h-11 min-w-0 flex-1 rounded-md border border-border-strong bg-surface px-3 text-md text-text-primary"
        />
        <Button type="submit" variant="primary" size="lg" className="h-11">
          Search
        </Button>
      </form>
      {search.q ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p role="status" className="text-base text-text-secondary">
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
            <EmptyState title="Nothing found">
              <p>Check the spelling, or try a shorter word.</p>
              {categories.length > 0 ? (
                <ul className="mt-3 flex flex-wrap gap-4">
                  {categories.map((c) => (
                    <li key={c.href}>
                      <a href={c.href}>{c.label}</a>
                    </li>
                  ))}
                </ul>
              ) : (
                <Link to="/">Go to the home page</Link>
              )}
            </EmptyState>
          )}
        </>
      ) : null}
    </div>
  );
}
