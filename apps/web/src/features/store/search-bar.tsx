import { useNavigate, useRouterState } from '@tanstack/react-router';
import { useEffect, useRef, type FormEvent } from 'react';
import { parseListingSearch } from './listing';
import { SuggestionList, useSuggestions } from './search-suggestions';

/**
 * The search field, drawn over the header. It searches on Enter. A plain GET form, so search
 * works before JavaScript loads.
 */
export function SearchBar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const current = useRouterState({
    select: (s) =>
      s.location.pathname === '/search' ? ((s.location.search as { q?: string }).q ?? '') : '',
  });
  const input = useRef<HTMLInputElement>(null);

  const toSearch = (q: string) => {
    onClose();
    void navigate({ to: '/search', search: parseListingSearch({ q }) });
  };
  const suggest = useSuggestions((choice) => {
    if (choice.kind === 'query') return toSearch(choice.value);
    onClose();
    void navigate({
      to: choice.kind === 'category' ? '/c/$slug' : '/p/$slug',
      params: { slug: choice.value },
    });
  });

  useEffect(() => {
    if (!open) suggest.close();
  }, [open, suggest.close]);

  useEffect(() => {
    if (!open || !input.current) return;
    input.current.value = current;
    input.current.focus({ preventScroll: true });
    input.current.select();
  }, [open, current]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = input.current?.value.trim();
    if (q) toSearch(q);
  }

  return (
    // Lines up with the header's content; only the field itself takes clicks.
    <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-16 max-w-[1360px] mx-auto px-md md:px-xl flex justify-end">
      <form
        role="search"
        action="/search"
        onSubmit={submit}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.defaultPrevented) onClose();
        }}
        data-open={open || undefined}
        className="store-search pointer-events-auto flex h-16 items-center gap-sm pl-md bg-light-surface"
      >
        <input
          {...suggest.input}
          ref={input}
          type="search"
          name="q"
          defaultValue={current}
          aria-label="Search products"
          placeholder="Search products, then press Enter"
          maxLength={100}
          enterKeyHint="search"
          className="min-w-0 flex-1 h-11 px-md bg-light-surface-container-lowest border border-light-outline-variant rounded-sm font-body text-body-md text-light-on-surface"
        />
        <SuggestionList {...suggest.list} />
        <button
          type="button"
          onClick={onClose}
          aria-label="Close search"
          className="press inline-flex shrink-0 items-center justify-center w-10 h-10 rounded-sm cursor-pointer hover:bg-light-surface-container-low"
        >
          <svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            aria-hidden="true"
          >
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </form>
    </div>
  );
}
