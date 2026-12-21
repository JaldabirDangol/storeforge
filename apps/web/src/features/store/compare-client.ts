/** The products the shopper is comparing: slugs, kept in this browser only. */
import { useSyncExternalStore } from 'react';

export const COMPARE_LIMIT = 4;
const KEY = 'storeforge.compare';
const EMPTY: readonly string[] = [];
const listeners = new Set<() => void>();
let cached: { raw: string | null; slugs: readonly string[] } = { raw: null, slugs: EMPTY };

/** Keeps what can be a product slug, once each, at most {@link COMPARE_LIMIT}. */
export function compareSlugs(value: unknown): string[] {
  const list = Array.isArray(value) ? value : [value];
  const slugs = list.filter(
    (v): v is string => typeof v === 'string' && /^[a-z0-9-]{1,200}$/.test(v),
  );
  return [...new Set(slugs)].slice(0, COMPARE_LIMIT);
}

export function readCompare(): readonly string[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    // Storage can be blocked; the list is then empty.
  }
  if (raw !== cached.raw) {
    let slugs: readonly string[] = EMPTY;
    try {
      slugs = compareSlugs(JSON.parse(raw ?? '[]'));
    } catch {
      // Unreadable: start again.
    }
    cached = { raw, slugs };
  }
  return cached.slugs;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

export const useCompare = (): readonly string[] =>
  useSyncExternalStore(subscribe, readCompare, () => EMPTY);

/** Adds the product, or removes it when it is there. False when the list is full. */
export function toggleCompare(slug: string): boolean {
  const current = readCompare();
  const has = current.includes(slug);
  if (!has && current.length >= COMPARE_LIMIT) return false;
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify(has ? current.filter((s) => s !== slug) : [...current, slug]),
    );
  } catch {
    return false;
  }
  for (const listener of listeners) listener();
  return true;
}
