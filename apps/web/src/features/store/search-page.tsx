import type { StoreSearchPage } from '@storeforge/contracts';
import { Sheet, Swap } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import type { StoreLink } from '../../server/storefront';
import { track } from './activity';
import { Chips, Refine } from './category-page';
import { filterCount, parseListingSearch, type ListingSearch } from './listing';
import { PagedGrid, Results, SortSelect, type ListingPage } from './listing-view';
import { Recommended } from './recommendations';
import { useFilterActivity } from './use-filter-activity';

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
  onSearchChange: (next: ListingSearch) => void;
  loadMore: (cursor: string) => Promise<ListingPage | null>;
}) {
  const [open, setOpen] = useState(false);
  const count = filterCount(search);
  useEffect(() => {
    if (search.q) track({ type: 'search', term: search.q });
  }, [search.q]);
  useFilterActivity(search);
  /** The filters rebuild the search from their own fields; the words stay. */
  const apply = (next: ListingSearch) => {
    setOpen(false);
    onSearchChange(parseListingSearch({ ...next, q: search.q }));
  };
  return (
    <div className="max-w-[1360px] mx-auto px-md md:px-xl py-2xl flex flex-col gap-xl">
      <h1 className="sr-only">Search</h1>
      {search.q ? (
        <div className="flex flex-col lg:flex-row items-start gap-2xl">
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setOpen(true)}
            className="press lg:hidden min-h-11 px-lg py-sm rounded-sm border border-light-outline-variant hover:border-light-primary font-label text-label-lg cursor-pointer"
          >
            {count > 0 ? `Filters (${count})` : 'Filters'}
          </button>
          <Sheet
            side="left"
            open={open}
            onOpenChange={setOpen}
            title="Filters"
            className="w-85 max-w-[90vw] lg:hidden"
          >
            <div className="stitch font-body pb-md">
              <Refine search={search} facets={page.facets} onApply={apply} />
            </div>
          </Sheet>
          <aside
            aria-label="Filter products"
            className="hidden lg:block lg:w-[248px] shrink-0 lg:sticky lg:top-16 lg:max-h-[calc(100dvh-4rem)] lg:overflow-y-auto lg:overscroll-contain lg:-mt-4 lg:pt-4 lg:-ml-1 lg:pl-1 lg:pr-xl lg:border-r lg:border-light-outline-variant"
          >
            <Refine search={search} facets={page.facets} onApply={apply} />
          </aside>
          <div className="flex-1 min-w-0 w-full flex flex-col gap-xl">
            <div className="flex flex-wrap items-center justify-between gap-md pb-md lg:sticky lg:top-16 lg:z-10 lg:-mt-4 lg:pt-4 bg-light-surface border-b border-light-outline-variant">
              <p role="status" className="font-mono text-mono-sm text-light-on-surface-variant">
                {page.closeMatches ? <span className="block">No exact match. </span> : null}
                <Swap value={`${page.total} ${search.q}`}>
                  {page.total} {page.closeMatches ? 'similar ' : ''}
                  {page.total === 1 ? 'result' : 'results'} for “{search.q}”
                </Swap>
              </p>
              <SortSelect search={search} onChange={(next) => onSearchChange(next)} />
            </div>
            <Chips search={search} facets={page.facets} onApply={apply} />
            <Results>
              {page.data.length > 0 ? (
                <PagedGrid
                  key={JSON.stringify(search)}
                  first={page}
                  path="/search"
                  search={search}
                  loadMore={loadMore}
                />
              ) : count > 0 ? (
                <div className="flex flex-col items-center gap-sm py-2xl text-center">
                  <h2 className="font-title text-title-md">No matching products</h2>
                  <p className="font-body text-body-md text-light-on-surface-variant">
                    Change or reset the filters to see more.
                  </p>
                </div>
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
                          <Link
                            to={c.href}
                            className="font-label text-label-lg text-light-secondary"
                          >
                            {c.label}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <Link to="/">Go to the home page</Link>
                  )}
                </div>
              )}
              {page.data.length === 0 ? <Recommended placement="search" /> : null}
            </Results>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-md py-2xl text-center">
          <h2 className="font-title text-title-md">What are you looking for?</h2>
          <p className="font-body text-body-md text-light-on-surface-variant">
            Type in the search bar above and press Enter.
          </p>
          <ul aria-label="Categories to browse" className="flex flex-wrap justify-center gap-sm">
            {categories.map((c) => (
              <li key={c.href}>
                <Link
                  to={c.href}
                  className="press inline-flex px-md py-xs rounded-sm border border-light-outline-variant hover:border-light-primary font-label text-label-md text-light-on-surface"
                >
                  {c.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
