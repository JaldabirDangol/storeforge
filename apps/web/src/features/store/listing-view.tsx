/**
 * The search page's sort control and product grid with "Load more". The URL holds the state; "Load more" is a real link to the next page,
 * which appends in place when the browser runs JavaScript.
 */
import type { PageInfo, StoreListingCard } from '@storeforge/contracts';
import { Spinner } from '@storeforge/ui';
import { Link, useRouterState } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { SORTS, parseListingSearch, type ListingSearch } from './listing';
import { ListingCard } from './listing-card';

export type OnSearchChange = (next: ListingSearch) => void;

/** The results on screen, dimmed while the next ones are on their way. */
export function Results({ children }: { children: ReactNode }) {
  const loading = useRouterState({ select: (s) => s.isLoading });
  return (
    <div
      aria-busy={loading || undefined}
      className={`store-settling flex flex-col gap-xl ${loading ? 'is-waiting' : ''}`}
    >
      {children}
    </div>
  );
}

export function SortSelect({
  search,
  onChange,
}: {
  search: ListingSearch;
  onChange: OnSearchChange;
}) {
  return (
    <label className="flex items-center gap-sm">
      <span className="font-mono text-mono-sm text-light-on-surface-variant uppercase">
        Sort by
      </span>
      <select
        value={search.sort ?? (search.q ? 'relevance' : '-publishedAt')}
        onChange={(e) =>
          onChange(
            parseListingSearch({
              ...search,
              sort: e.target.value,
              cursor: undefined,
              page: undefined,
            }),
          )
        }
        className="bg-light-surface-container-lowest border border-light-outline-variant rounded-sm py-xs pl-md font-label text-label-md text-light-on-surface cursor-pointer"
      >
        {search.q ? <option value="relevance">Best match</option> : null}
        {SORTS.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export interface ListingPage {
  data: StoreListingCard[];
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
    <div className="flex flex-col gap-xl">
      <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-lg items-stretch">
        {pages
          .flatMap((p) => p.data)
          .map((card, i) => (
            <li key={card.slug}>
              <ListingCard card={card} eager={i < 2} compact />
            </li>
          ))}
      </ul>
      {nextCursor ? (
        <div className="flex flex-col items-center gap-sm">
          <a
            href={`${path}?${urlQuery({ ...search, cursor: nextCursor })}`}
            aria-busy={state === 'loading' || undefined}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              if (state !== 'loading') void load(nextCursor);
            }}
            className="press inline-flex items-center gap-sm px-xl py-sm rounded-sm border border-light-outline-variant hover:border-light-primary font-label text-label-lg text-light-on-surface no-underline"
          >
            {state === 'loading' ? <Spinner /> : null}
            {state === 'loading' ? 'Loading' : 'Load more'}
          </a>
          {state === 'failed' ? (
            <p role="alert" className="animate-enter font-body text-body-md text-light-error">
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
