/**
 * The shopper's wishlist: product slugs kept in this browser, so it needs no sign-in and does not
 * follow them to another device.
 */
import { useSyncExternalStore } from 'react';
import { track } from './activity';

const KEY = 'storeforge.wishlist';
const LIMIT = 50;
const EMPTY: readonly string[] = [];
const listeners = new Set<() => void>();
let cached: { raw: string | null; slugs: readonly string[] } = { raw: null, slugs: EMPTY };

function read(): readonly string[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    // Storage can be blocked; the list is then empty.
  }
  if (raw !== cached.raw) {
    let slugs = EMPTY;
    try {
      const value: unknown = JSON.parse(raw ?? '[]');
      if (Array.isArray(value)) slugs = value.filter((v) => typeof v === 'string').slice(0, LIMIT);
    } catch {
      // Unreadable: start again.
    }
    cached = { raw, slugs };
  }
  return cached.slugs;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Another tab changed it.
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

export const useWishlist = (): readonly string[] =>
  useSyncExternalStore(subscribe, read, () => EMPTY);

/** Adds the product, or removes it when it is already saved. The newest comes first. */
export function toggleWishlist(slug: string): void {
  const current = read();
  const next = current.includes(slug)
    ? current.filter((s) => s !== slug)
    : [slug, ...current].slice(0, LIMIT);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    return;
  }
  track({ type: current.includes(slug) ? 'wishlist_remove' : 'wishlist_add', product: slug });
  for (const listener of listeners) listener();
}
