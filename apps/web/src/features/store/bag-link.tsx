import { Link, useLocation } from '@tanstack/react-router';
import { Suspense, lazy, useState, type MouseEvent, type ReactNode } from 'react';
import { setBagOpen, useBagOpen } from './cart-client';

const drawer = () => import('./bag-drawer');
const BagDrawer = lazy(drawer);

/** A failed preload is tried again by the click, which then falls back to the page. */
const preload = () => void drawer().catch(() => undefined);

/**
 * A link to the bag page that opens the bag beside the current page instead. It stays a link:
 * it works before JavaScript loads, and in a new tab.
 */
export function BagLink({
  label,
  className,
  children,
}: {
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  const onBagPage = useLocation({ select: (l) => /^\/(cart|checkout)/.test(l.pathname) });

  function onClick(event: MouseEvent<HTMLAnchorElement>) {
    if (onBagPage || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    drawer().then(
      () => setBagOpen(true),
      () => window.location.assign('/cart'),
    );
  }

  return (
    <Link
      to="/cart"
      aria-label={label}
      onClick={onClick}
      onPointerEnter={preload}
      onFocus={preload}
      className={className}
    >
      {children}
    </Link>
  );
}

/** Mounted once by the store shell; renders nothing until the bag is first opened. */
export function BagDrawerSlot() {
  const open = useBagOpen();
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  return opened ? (
    <Suspense fallback={null}>
      <BagDrawer />
    </Suspense>
  ) : null;
}
