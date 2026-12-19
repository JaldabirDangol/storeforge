/**
 * The parts category and search pages share: the sort control, the filter form and the product
 * grid with "Load more". The URL holds the state; "Load more" is a real link to the next page,
 * which appends in place when the browser runs JavaScript.
 */
import type { PageInfo, StoreCategoryPage, StoreProductCard } from '@storeforge/contracts';
import { Button, Checkbox, Input, Sheet, buttonVariants, formatMoney } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { SORTS, filterCount, parseListingSearch, type ListingSearch } from './listing';
import { ProductGrid } from './product-card';

export type OnSearchChange = (next: ListingSearch) => void;

export function SortSelect({
  search,
  onChange,
}: {
  search: ListingSearch;
  onChange: OnSearchChange;
}) {
  return (
    <label className="flex items-center gap-2 text-base">
      <span className="text-text-secondary">Sort by</span>
      <select
        value={search.sort ?? '-publishedAt'}
        onChange={(e) =>
          onChange(parseListingSearch({ ...search, sort: e.target.value, cursor: undefined }))
        }
        className="h-11 rounded-md border border-border-strong bg-surface px-3 text-md text-text-primary"
      >
        {SORTS.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function FilterForm({
  search,
  facets,
  onApply,
}: {
  search: ListingSearch;
  facets: StoreCategoryPage['facets'];
  onApply: OnSearchChange;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onApply(
      parseListingSearch({
        sort: search.sort,
        min: form.get('min'),
        max: form.get('max'),
        inStock: form.get('inStock') ?? undefined,
        brand: form.getAll('brand'),
        option: form.getAll('option'),
      }),
    );
  }
  return (
    // The key resets the uncontrolled fields when the URL changes. Without JavaScript the
    // form is a plain GET of this page.
    <form
      key={JSON.stringify(search)}
      method="get"
      onSubmit={submit}
      className="flex flex-col gap-5"
    >
      {search.sort ? <input type="hidden" name="sort" value={search.sort} /> : null}
      <Checkbox
        label="In stock only"
        name="inStock"
        value="true"
        defaultChecked={search.inStock ?? false}
      />
      {facets.price ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 font-medium">Price (Rs)</legend>
          <p className="text-sm text-text-secondary">
            {formatMoney(facets.price.min)} to {formatMoney(facets.price.max)}
          </p>
          <div className="grid grid-cols-2 gap-2">
            {(['min', 'max'] as const).map((name) => (
              <Input
                key={name}
                label={name === 'min' ? 'From' : 'To'}
                name={name}
                type="number"
                inputMode="numeric"
                min={0}
                defaultValue={search[name] ?? ''}
                className="h-11 w-full text-md sm:h-11"
              />
            ))}
          </div>
        </fieldset>
      ) : null}
      {facets.brands.length > 0 ? (
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 font-medium">Brand</legend>
          {facets.brands.map((brand) => (
            <Checkbox
              key={brand}
              label={brand}
              name="brand"
              value={brand}
              defaultChecked={search.brand?.includes(brand) ?? false}
            />
          ))}
        </fieldset>
      ) : null}
      {facets.options.map((option) => (
        <fieldset key={option.name} className="flex flex-col gap-1">
          <legend className="mb-1 font-medium">{option.name}</legend>
          {option.values.map((value) => (
            <Checkbox
              key={value}
              label={value}
              name="option"
              value={`${option.name}:${value}`}
              defaultChecked={search.option?.includes(`${option.name}:${value}`) ?? false}
            />
          ))}
        </fieldset>
      ))}
      <Button type="submit" variant="primary" size="lg" className="h-11">
        Show results
      </Button>
    </form>
  );
}

/** A bottom sheet on phones, a left column from 1024 px. */
export function Filters({
  search,
  facets,
  onApply,
}: {
  search: ListingSearch;
  facets: StoreCategoryPage['facets'];
  onApply: OnSearchChange;
}) {
  const [open, setOpen] = useState(false);
  const count = filterCount(search);
  const clear = () => {
    setOpen(false);
    onApply(parseListingSearch({ sort: search.sort }));
  };
  return (
    <>
      <div className="lg:hidden">
        <Button size="lg" className="h-11" onClick={() => setOpen(true)} aria-expanded={open}>
          {count > 0 ? `Filters (${count})` : 'Filters'}
        </Button>
        <Sheet side="bottom" open={open} onOpenChange={setOpen} title="Filters">
          <div className="flex flex-col gap-3 pb-6">
            <FilterForm
              search={search}
              facets={facets}
              onApply={(next) => {
                setOpen(false);
                onApply(next);
              }}
            />
            {count > 0 ? <Button onClick={clear}>Clear filters</Button> : null}
          </div>
        </Sheet>
      </div>
      <aside aria-label="Filters" className="hidden w-56 shrink-0 flex-col gap-3 lg:flex">
        <FilterForm search={search} facets={facets} onApply={onApply} />
        {count > 0 ? <Button onClick={clear}>Clear filters</Button> : null}
      </aside>
    </>
  );
}

export interface ListingPage {
  data: StoreProductCard[];
  page: PageInfo;
}

/**
 * The grid and "Load more". Mount it with a key made of the URL state so appended pages are
 * dropped when the filters change.
 */
export function PagedGrid({
  first,
  path,
  search,
  loadMore,
}: {
  first: ListingPage;
  path: string;
  search: ListingSearch;
  loadMore: (cursor: string) => Promise<ListingPage | null>;
}) {
  const [more, setMore] = useState<ListingPage[]>([]);
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle');
  const pages = [first, ...more];
  const { nextCursor } = pages.at(-1)!.page;

  async function load(cursor: string) {
    setState('loading');
    const next = await loadMore(cursor).catch(() => null);
    if (next) setMore((all) => [...all, next]);
    setState(next ? 'idle' : 'failed');
  }

  return (
    <div className="flex flex-col gap-8">
      <ProductGrid products={pages.flatMap((p) => p.data)} eager={2} />
      {nextCursor ? (
        <div className="flex flex-col items-center gap-2">
          <a
            href={`${path}?${urlQuery({ ...search, cursor: nextCursor })}`}
            aria-busy={state === 'loading' || undefined}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              if (state !== 'loading') void load(nextCursor);
            }}
            className={buttonVariants({ size: 'lg', className: 'h-11 no-underline' })}
          >
            {state === 'loading' ? 'Loading' : 'Load more'}
          </a>
          {state === 'failed' ? (
            <p role="alert" className="text-base text-danger">
              Could not load more products. Try again.
            </p>
          ) : null}
        </div>
      ) : null}
      {search.cursor ? (
        <p className="text-center">
          <Link to="." search={{ ...search, cursor: undefined }}>
            Back to the first page
          </Link>
        </p>
      ) : null}
    </div>
  );
}

function urlQuery(search: ListingSearch): string {
  const p = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (value === undefined) continue;
    for (const v of Array.isArray(value) ? value : [value]) p.append(key, String(v));
  }
  return p.toString();
}
