/**
 * A category page as designed in Stitch ("Himal Accessories"), showing the store's own products:
 * the Refine sidebar, the sort bar, the card grid and numbered pages. The URL holds the state.
 */
import { STORE_PAGE_LIMIT, type StoreCategoryPage } from '@storeforge/contracts';
import { Link } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { SORTS, filterCount, parseListingSearch, type ListingSearch } from './listing';
import type { OnSearchChange } from './listing-view';
import { ListingCard, swatchColour } from './listing-card';

const LABEL = 'font-mono text-mono-sm text-light-on-surface-variant uppercase tracking-wider';
const GROUP = 'flex flex-col gap-sm pb-lg border-b border-light-outline-variant';
const BOX = 'w-4 h-4 accent-light-primary rounded-sm border border-light-outline-variant';
const FIELD =
  'w-full px-sm py-xs bg-light-surface-container-low border border-light-outline-variant rounded-sm font-mono text-mono-sm text-light-on-surface';

function Check({
  name,
  value,
  label,
  checked,
  count,
}: {
  name: string;
  value: string;
  label: string;
  checked: boolean;
  count?: number;
}) {
  return (
    <label className="flex items-center gap-sm cursor-pointer select-none">
      <input type="checkbox" name={name} value={value} defaultChecked={checked} className={BOX} />
      <span className="font-body text-body-md text-light-on-surface">{label}</span>
      {count === undefined ? null : (
        <span className="ml-auto font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
          {count}
        </span>
      )}
    </label>
  );
}

const SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'];
/** Letter sizes from small to large, numbers by value, anything else last as it came. */
function sizeOrder(a: string, b: string): number {
  const rank = (v: string) => {
    const letter = SIZES.indexOf(v.toUpperCase());
    if (letter >= 0) return letter;
    const n = Number.parseFloat(v);
    return Number.isNaN(n) ? Number.MAX_SAFE_INTEGER : SIZES.length + n;
  };
  return rank(a) - rank(b);
}

/** Sizes are a grid of buttons, colours are swatches, any other option is a list. */
function OptionGroup({
  option,
  selected,
}: {
  option: { name: string; values: string[] };
  selected: readonly string[];
}) {
  const size = /size/i.test(option.name);
  const values = size ? [...option.values].sort(sizeOrder) : option.values;
  const entries = values.map((value) => {
    const key = `${option.name}:${value}`;
    return { value, key, checked: selected.includes(key) };
  });
  // A colour that cannot be drawn would be an unreadable box, so then the names are listed.
  const colour = /^colou?r$/i.test(option.name) && option.values.every(swatchColour);
  return (
    <fieldset className={GROUP}>
      <legend className={`${LABEL} mb-sm`}>{option.name}</legend>
      <div
        className={
          size
            ? 'grid grid-cols-3 gap-xs'
            : colour
              ? 'flex flex-wrap gap-sm'
              : 'flex flex-col gap-sm'
        }
      >
        {entries.map(({ value, key, checked }) =>
          size || colour ? (
            <label key={value} title={value} className="relative cursor-pointer select-none">
              <input
                type="checkbox"
                name="option"
                value={key}
                defaultChecked={checked}
                aria-label={value}
                className="peer sr-only"
              />
              {size ? (
                <span className="flex items-center justify-center py-xs rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm text-light-on-surface peer-checked:bg-light-primary peer-checked:text-light-on-primary peer-checked:border-light-primary peer-focus-visible:ring-2 peer-focus-visible:ring-light-primary">
                  {value}
                </span>
              ) : (
                <span
                  className="block w-6 h-6 rounded-sm border border-light-outline-variant peer-checked:ring-2 peer-checked:ring-light-primary peer-checked:ring-offset-2 peer-focus-visible:ring-2 peer-focus-visible:ring-light-secondary"
                  style={{ backgroundColor: swatchColour(value) }}
                />
              )}
            </label>
          ) : (
            <Check key={value} name="option" value={key} label={value} checked={checked} />
          ),
        )}
      </div>
    </fieldset>
  );
}

const rupees = (paisa: number) => Math.round(paisa / 100);

function Refine({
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
        onSale: form.get('onSale') ?? undefined,
        category: form.getAll('category'),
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
      className="flex flex-col gap-lg"
    >
      {search.sort ? <input type="hidden" name="sort" value={search.sort} /> : null}
      <div className="flex items-center justify-between pb-md border-b border-light-outline-variant">
        <h2 className="font-title text-title-md text-light-on-surface">Refine</h2>
        {filterCount(search) > 0 ? (
          <button
            type="button"
            onClick={() => onApply(parseListingSearch({ sort: search.sort }))}
            className="font-mono text-mono-sm text-light-secondary underline underline-offset-4 cursor-pointer"
          >
            Reset all
          </button>
        ) : null}
      </div>
      <div className={GROUP}>
        <span className={LABEL}>Availability</span>
        <Check
          name="inStock"
          value="true"
          label="In stock only"
          checked={search.inStock ?? false}
        />
        {facets.onSale || search.onSale ? (
          <Check name="onSale" value="true" label="On sale" checked={search.onSale ?? false} />
        ) : null}
      </div>
      {facets.categories.length > 0 ? (
        <fieldset className={GROUP}>
          <legend className={`${LABEL} mb-sm`}>Category</legend>
          <div className="flex flex-col gap-sm">
            {facets.categories.map((c) => (
              <Check
                key={c.slug}
                name="category"
                value={c.slug}
                label={c.name}
                count={c.count}
                checked={search.category?.includes(c.slug) ?? false}
              />
            ))}
          </div>
        </fieldset>
      ) : null}
      {facets.brands.length > 0 ? (
        <fieldset className={GROUP}>
          <legend className={`${LABEL} mb-sm`}>Brand</legend>
          {facets.brands.map((b) => (
            <Check
              key={b}
              name="brand"
              value={b}
              label={b}
              checked={search.brand?.includes(b) ?? false}
            />
          ))}
        </fieldset>
      ) : null}
      {facets.options.map((option) => (
        <OptionGroup key={option.name} option={option} selected={search.option ?? []} />
      ))}
      {facets.price ? (
        <div className={GROUP}>
          <div className="flex items-center justify-between gap-sm">
            <span className={LABEL}>Price (Rs)</span>
            <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
              {rupees(facets.price.min.amount).toLocaleString('en-IN')} –{' '}
              {rupees(facets.price.max.amount).toLocaleString('en-IN')}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-sm">
            {(['min', 'max'] as const).map((name) => (
              <label key={name} className="flex flex-col gap-xs">
                <span className="font-label text-label-md text-light-on-surface-variant">
                  {name === 'min' ? 'From' : 'To'}
                </span>
                <input
                  name={name}
                  type="number"
                  min={0}
                  inputMode="numeric"
                  placeholder={String(rupees(facets.price![name].amount))}
                  defaultValue={search[name] ?? ''}
                  className={FIELD}
                />
              </label>
            ))}
          </div>
        </div>
      ) : null}
      <button
        type="submit"
        className="w-full inline-flex items-center justify-center px-lg py-sm bg-light-primary text-light-on-primary rounded-sm border border-light-primary hover:bg-light-primary-container cursor-pointer"
      >
        <span className="font-label text-label-lg">Show results</span>
      </button>
    </form>
  );
}

/** 1, the pages around the current one, and the last; `0` marks a gap. */
export function pageNumbers(current: number, last: number): number[] {
  const wanted = [...new Set([1, current - 1, current, current + 1, last])]
    .filter((n) => n >= 1 && n <= last)
    .sort((a, b) => a - b);
  return wanted.flatMap((n, i) => (i > 0 && n - wanted[i - 1]! > 1 ? [0, n] : [n]));
}

export function CategoryView({
  page,
  search,
  onSearchChange,
}: {
  page: StoreCategoryPage;
  search: ListingSearch;
  onSearchChange: OnSearchChange;
}) {
  const [open, setOpen] = useState(false);
  const { category, total } = page;
  const current = search.page ?? 1;
  const last = Math.max(1, Math.ceil(total / STORE_PAGE_LIMIT));
  const first = (current - 1) * STORE_PAGE_LIMIT + 1;
  const count = filterCount(search);
  const number =
    'inline-flex items-center justify-center w-9 h-9 rounded-sm font-mono text-mono-sm tabular-nums border';
  const crumb = 'font-mono text-mono-sm text-light-on-surface-variant hover:text-light-primary';

  return (
    <>
      <section className="bg-light-surface-container-lowest border-b border-light-outline-variant">
        <div className="max-w-[1360px] mx-auto px-md md:px-xl py-2xl">
          <nav aria-label="Breadcrumb" className="flex items-center gap-sm mb-md">
            <Link to="/" className={crumb}>
              Home
            </Link>
            <span className={crumb} aria-hidden="true">
              /
            </span>
            {category.parent ? (
              <>
                <Link to="/c/$slug" params={{ slug: category.parent.slug }} className={crumb}>
                  {category.parent.name}
                </Link>
                <span className={crumb} aria-hidden="true">
                  /
                </span>
              </>
            ) : null}
            <span className="font-mono text-mono-sm text-light-on-surface">{category.name}</span>
          </nav>
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-md">
            <div className="flex flex-col gap-xs max-w-2xl">
              <h1 className="font-headline text-display-lg text-light-on-surface">
                {category.name}
              </h1>
              {category.description ? (
                <p className="font-body text-body-lg text-light-on-surface-variant">
                  {category.description}
                </p>
              ) : null}
              {category.children.length > 0 ? (
                <ul className="flex flex-wrap gap-sm pt-sm">
                  {category.children.map((c) => (
                    <li key={c.slug}>
                      <Link
                        to="/c/$slug"
                        params={{ slug: c.slug }}
                        className="inline-flex px-md py-xs rounded-sm border border-light-outline-variant hover:border-light-primary font-label text-label-md text-light-on-surface"
                      >
                        {c.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            <span className="font-mono text-mono-md text-light-on-surface-variant tabular-nums shrink-0">
              {total} {total === 1 ? 'product' : 'products'}
            </span>
          </div>
        </div>
      </section>

      <section className="max-w-[1360px] mx-auto px-md md:px-xl py-2xl">
        <div className="flex flex-col lg:flex-row items-start gap-2xl">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="lg:hidden px-lg py-sm rounded-sm border border-light-outline-variant font-label text-label-lg"
          >
            {count > 0 ? `Filters (${count})` : 'Filters'}
          </button>
          <aside
            aria-label="Filter products"
            className={`${open ? 'block' : 'hidden'} lg:block w-full lg:w-[248px] shrink-0 lg:pr-xl lg:border-r lg:border-light-outline-variant`}
          >
            <Refine
              search={search}
              facets={page.facets}
              onApply={(next) => {
                setOpen(false);
                onSearchChange(next);
              }}
            />
          </aside>
          <div className="flex-1 min-w-0 w-full flex flex-col gap-xl">
            <div className="flex flex-wrap items-center justify-between gap-md pb-md border-b border-light-outline-variant">
              <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                Showing {page.data.length} of {total} {total === 1 ? 'product' : 'products'}
              </span>
              <label className="flex items-center gap-sm">
                <span className="font-mono text-mono-sm text-light-on-surface-variant uppercase">
                  Sort by
                </span>
                <select
                  value={search.sort ?? '-publishedAt'}
                  onChange={(e) =>
                    onSearchChange(
                      parseListingSearch({ ...search, sort: e.target.value, page: undefined }),
                    )
                  }
                  className="bg-light-surface-container-lowest border border-light-outline-variant rounded-sm py-xs pl-md font-label text-label-md text-light-on-surface cursor-pointer"
                >
                  {SORTS.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {page.data.length > 0 ? (
              <ul className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-lg items-stretch">
                {page.data.map((card, i) => (
                  <li key={card.slug}>
                    <ListingCard card={card} eager={i < 2} />
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex flex-col items-center gap-sm py-2xl text-center">
                <h2 className="font-title text-title-md">
                  {count > 0 ? 'No matching products' : 'No products here'}
                </h2>
                <p className="font-body text-body-md text-light-on-surface-variant">
                  {count > 0 ? 'Change or reset the filters to see more.' : 'Check back soon.'}
                </p>
                {count > 0 ? (
                  <button
                    type="button"
                    onClick={() => onSearchChange(parseListingSearch({ sort: search.sort }))}
                    className="px-lg py-sm rounded-sm border border-light-outline-variant hover:border-light-primary font-label text-label-lg cursor-pointer"
                  >
                    Reset filters
                  </button>
                ) : null}
              </div>
            )}
            {last > 1 && page.data.length > 0 ? (
              <div className="pt-xl border-t border-light-outline-variant flex flex-wrap items-center justify-between gap-md">
                <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                  Showing {first}–{first + page.data.length - 1} of {total} products
                </span>
                <nav aria-label="Pages" className="flex items-center gap-xs">
                  {pageNumbers(current, last).map((n, i) =>
                    n === 0 ? (
                      <span key={`gap${i}`} aria-hidden="true">
                        …
                      </span>
                    ) : (
                      <Link
                        key={n}
                        to="/c/$slug"
                        params={{ slug: category.slug }}
                        search={{ ...search, page: n === 1 ? undefined : n }}
                        aria-current={n === current ? 'page' : undefined}
                        className={`${number} ${
                          n === current
                            ? 'bg-light-primary text-light-on-primary border-light-primary'
                            : 'bg-light-surface-container-lowest text-light-on-surface border-light-outline-variant hover:border-light-primary'
                        }`}
                      >
                        {n}
                      </Link>
                    ),
                  )}
                </nav>
              </div>
            ) : null}
          </div>
        </div>
      </section>
    </>
  );
}
