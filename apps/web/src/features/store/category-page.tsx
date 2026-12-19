import type { StoreCategoryPage } from '@storeforge/contracts';
import { Breadcrumbs, EmptyState } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { filterCount, type ListingSearch } from './listing';
import {
  Filters,
  PagedGrid,
  SortSelect,
  type ListingPage,
  type OnSearchChange,
} from './listing-view';

export function CategoryView({
  page,
  search,
  onSearchChange,
  loadMore,
}: {
  page: StoreCategoryPage;
  search: ListingSearch;
  onSearchChange: OnSearchChange;
  loadMore: (cursor: string) => Promise<ListingPage | null>;
}) {
  const { category, total } = page;
  return (
    <div className="flex flex-col gap-6">
      <Breadcrumbs
        items={[
          { label: 'Home', link: <Link to="/">Home</Link> },
          ...(category.parent
            ? [
                {
                  label: category.parent.name,
                  link: (
                    <Link to="/c/$slug" params={{ slug: category.parent.slug }}>
                      {category.parent.name}
                    </Link>
                  ),
                },
              ]
            : []),
          { label: category.name },
        ]}
      />
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold lg:text-3xl">{category.name}</h1>
        {category.description ? (
          <p className="max-w-160 text-text-secondary">{category.description}</p>
        ) : null}
        <p className="text-base text-text-secondary">
          {total} {total === 1 ? 'product' : 'products'}
        </p>
        {category.children.length > 0 ? (
          <ul className="flex flex-wrap gap-2">
            {category.children.map((c) => (
              <li key={c.slug}>
                <Link
                  to="/c/$slug"
                  params={{ slug: c.slug }}
                  className="flex h-11 items-center rounded-md border border-border-strong px-4 text-base text-text-primary no-underline"
                >
                  {c.name}
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </header>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-10">
        <Filters search={search} facets={page.facets} onApply={onSearchChange} />
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <div className="flex justify-end">
            <SortSelect search={search} onChange={onSearchChange} />
          </div>
          {page.data.length > 0 ? (
            <PagedGrid
              key={JSON.stringify(search)}
              first={page}
              path={`/c/${category.slug}`}
              search={search}
              loadMore={loadMore}
            />
          ) : (
            <EmptyState
              title={filterCount(search) > 0 ? 'No matching products' : 'No products yet'}
            >
              {filterCount(search) > 0
                ? 'Change or clear the filters to see more.'
                : 'This category has no products yet. Check back soon.'}
            </EmptyState>
          )}
        </div>
      </div>
    </div>
  );
}
