import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { BagIcon, SearchIcon } from '../icons';

export interface StoreInfo {
  name: string;
}

/**
 * Storefront chrome. The merchant's name, logo and brand color lead; the
 * platform stays quiet. Real store settings come from the API later.
 */
export function StoreShell({ store, children }: { store: StoreInfo; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-bg text-md">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-14 max-w-[1240px] items-center gap-4 px-4 sm:px-6">
          <Link to="/" className="text-lg font-semibold text-text-primary no-underline">
            {store.name}
          </Link>
          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              aria-label="Search"
              className="flex size-11 items-center justify-center rounded-md text-text-secondary hover:bg-surface-sunken [&>svg]:size-5"
            >
              <SearchIcon />
            </button>
            <button
              type="button"
              aria-label="Bag, 0 items"
              className="flex size-11 items-center justify-center rounded-md text-text-secondary hover:bg-surface-sunken [&>svg]:size-5"
            >
              <BagIcon />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1240px] flex-1 px-4 py-8 sm:px-6 sm:py-12">
        {children}
      </main>

      <footer className="border-t border-border bg-surface">
        <div className="mx-auto flex max-w-[1240px] flex-col gap-1 px-4 py-6 text-sm text-text-secondary sm:flex-row sm:justify-between sm:px-6">
          <span>{store.name}</span>
          <span className="text-text-muted">Powered by StoreForge</span>
        </div>
      </footer>
    </div>
  );
}
