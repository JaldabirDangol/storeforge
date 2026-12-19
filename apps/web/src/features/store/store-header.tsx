import { IconButton, Sheet } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import type { Storefront } from '../../server/storefront';
import { BagIcon, CustomersIcon, MenuIcon, SearchIcon } from '../icons';
import { fetchCart, useBagCount } from './cart-client';

/** Logo image if the merchant has one, otherwise their initial on the brand colour. */
export function StoreMark({ store }: { store: Pick<Storefront, 'name' | 'logoUrl'> }) {
  if (store.logoUrl) {
    return (
      <img
        src={store.logoUrl}
        alt=""
        height={28}
        className="h-7 w-auto max-w-32 shrink-0 rounded-md object-contain"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex size-7 shrink-0 items-center justify-center rounded-md bg-brand text-sm font-semibold text-on-brand"
    >
      {store.name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

function bagLabel(count: number) {
  return `Bag, ${count} ${count === 1 ? 'item' : 'items'}`;
}

/**
 * Storefront header: optional promo bar, menu (phones, when there are
 * categories), the merchant's mark and name, categories from 1024 px, search,
 * account and bag. 56 px on phones, 64 px from 1024 px; 44 px touch targets.
 */
export function StoreHeader({ store }: { store: Storefront }) {
  const bagCount = useBagCount();
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    void fetchCart();
  }, []);
  const hasCategories = store.categories.length > 0;

  return (
    <>
      {store.promo ? (
        <p className="store-eyebrow bg-brand px-4 py-1.5 text-center text-on-brand normal-case!">
          {store.promo}
        </p>
      ) : null}
      <header className="sticky top-0 z-20 border-b border-border bg-surface">
        <div className="mx-auto flex h-14 max-w-310 items-center gap-1 px-1.5 lg:h-16 lg:gap-10 lg:px-8">
          {hasCategories ? (
            <IconButton
              label="Menu"
              size="lg"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(true)}
              className="text-text-primary lg:hidden"
            >
              <MenuIcon />
            </IconButton>
          ) : null}
          <Link
            to="/"
            className="flex min-w-0 items-center gap-2 px-1 text-lg font-semibold whitespace-nowrap text-text-primary no-underline lg:px-0"
          >
            <StoreMark store={store} />
            <span className="truncate">{store.name}</span>
          </Link>
          {hasCategories ? (
            <nav aria-label="Categories" className="hidden self-stretch lg:flex">
              <ul className="flex gap-7">
                {store.categories.map((category) => (
                  <li key={category.href} className="flex">
                    <a
                      href={category.href}
                      className="flex items-center border-b-2 border-transparent pt-0.5 text-sm font-semibold whitespace-nowrap text-text-primary no-underline hover:text-(--store-rust)"
                    >
                      {category.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
          <div className="ml-auto flex items-center lg:-mr-2.5">
            <Link
              to="/search"
              aria-label="Search"
              className="inline-flex size-11 items-center justify-center rounded-md text-text-primary hover:bg-surface-sunken"
            >
              <SearchIcon />
            </Link>
            <Link
              to="/account"
              aria-label="Your account"
              className="inline-flex size-11 items-center justify-center rounded-md text-text-primary hover:bg-surface-sunken"
            >
              <CustomersIcon />
            </Link>
            <Link
              to="/cart"
              aria-label={bagLabel(bagCount)}
              className="relative inline-flex size-11 items-center justify-center rounded-md text-text-primary hover:bg-surface-sunken"
            >
              <BagIcon />
              {bagCount > 0 ? (
                <span
                  aria-hidden="true"
                  className="absolute top-1 right-0.5 min-w-4 rounded-full bg-accent px-1 text-xs leading-4 font-semibold text-on-accent tabular"
                >
                  {bagCount}
                </span>
              ) : null}
            </Link>
          </div>
        </div>
      </header>
      {hasCategories ? (
        <Sheet side="left" open={menuOpen} onOpenChange={setMenuOpen} title={store.name}>
          <nav aria-label="Categories" className="-mx-2 pb-4">
            <ul className="flex flex-col">
              {store.categories.map((category) => (
                <li key={category.href}>
                  <a
                    href={category.href}
                    className="flex h-11 items-center rounded-md px-2 text-md text-text-primary no-underline hover:bg-surface-sunken"
                  >
                    {category.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </Sheet>
      ) : null}
    </>
  );
}
