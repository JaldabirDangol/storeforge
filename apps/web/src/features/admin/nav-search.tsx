import { useEffect, useId, useRef } from 'react';
import { SearchIcon } from '../icons';

/** True when a typed key should not trigger a shortcut (focus is in a text field). */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

export interface NavSearchProps {
  query: string;
  onQueryChange: (query: string) => void;
  /** Enter: open the first matching page. */
  onSubmit: () => void;
  /** Number of matching pages, announced to screen readers. */
  matches: number;
}

/**
 * Search field at the top of the sidebar. Typing filters the navigation in
 * place; Enter opens the first match; "/" focuses it from anywhere.
 */
export function NavSearch({ query, onQueryChange, onSubmit, matches }: NavSearchProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== '/' || isTyping(event.target) || event.metaKey || event.ctrlKey) return;
      if (!input.current || input.current.offsetParent === null) return;
      event.preventDefault();
      input.current.focus();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <form
      role="search"
      aria-label="Pages"
      className="relative"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <label htmlFor={id} className="sr-only">
        Search pages
      </label>
      <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-text-muted" />
      <input
        ref={input}
        id={id}
        type="search"
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && query) {
            event.preventDefault();
            onQueryChange('');
          }
        }}
        placeholder="Search or jump to"
        autoComplete="off"
        className="h-8 w-full rounded-md border border-border bg-surface pr-14 pl-8 text-sm text-text-primary placeholder:text-text-muted focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent pointer-coarse:h-10 pointer-coarse:text-md"
      />
      <kbd className="font-sans pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded-sm border border-border bg-surface-sunken px-1 text-xs text-text-secondary">
        Ctrl K
      </kbd>
      <p className="sr-only" aria-live="polite">
        {query ? `${matches} ${matches === 1 ? 'page matches' : 'pages match'}` : ''}
      </p>
    </form>
  );
}
