import { Dialog } from '@storeforge/ui';
import { useNavigate } from '@tanstack/react-router';
import { useId, useState, type KeyboardEvent } from 'react';
import { allAdminNav, filterNav } from './nav';

/**
 * Ctrl/Cmd K: jump to a page. Phase 2 adds recent orders, products,
 * customers and actions. Opens instantly (no animation), combobox pattern.
 */
export function CommandMenu({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();
  const results = filterNav(allAdminNav, query);
  const current = Math.min(active, Math.max(results.length - 1, 0));

  function close() {
    setQuery('');
    setActive(0);
    onOpenChange(false);
  }

  function go(index: number) {
    const item = results[index];
    if (!item) return;
    close();
    void navigate({ to: item.to });
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((current + 1) % Math.max(results.length, 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((current - 1 + results.length) % Math.max(results.length, 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      go(current);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
      title="Search or jump to"
      hideTitle
      className="mt-[12vh] mb-auto open:animate-none open:backdrop:animate-none"
    >
      <div className="flex flex-col">
        <input
          data-autofocus
          role="combobox"
          aria-label="Search pages"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={results[current] ? `${listId}-${current}` : undefined}
          aria-autocomplete="list"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          placeholder="Search pages"
          className="h-12 border-b border-border bg-transparent px-4 text-md text-text-primary outline-none placeholder:text-text-muted"
        />
        <p className="px-4 pt-3 pb-1 text-sm text-text-secondary" aria-live="polite">
          {results.length === 0 ? `No results for "${query}"` : 'Pages'}
        </p>
        <ul
          id={listId}
          role="listbox"
          aria-label="Pages"
          className="max-h-80 overflow-y-auto px-2 pb-2"
        >
          {results.map((item, index) => {
            const Icon = item.icon;
            return (
              <li
                key={item.to}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === current}
                onMouseMove={() => setActive(index)}
                onClick={() => go(index)}
                className="flex h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 text-text-primary aria-selected:bg-surface-sunken [&>svg]:text-text-muted"
              >
                <Icon />
                {item.label}
              </li>
            );
          })}
        </ul>
      </div>
    </Dialog>
  );
}
