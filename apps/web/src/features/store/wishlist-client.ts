/**
 * The shopper's wishlist: product slugs. A guest's list lives in this browser only. For a
 * signed-in shopper the account holds it and the browser keeps a copy: the list is merged into
 * the account at sign-in and dropped from the browser at sign-out.
 */
import { useSyncExternalStore } from 'react';
import { track } from './activity';

const KEY = 'storeforge.wishlist';
/** Set while this browser's list is a copy of an account's. */
const ACCOUNT_KEY = 'storeforge.wishlist.account';
const API = '/api/v1/store/me/wishlist';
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

function write(slugs: readonly string[] | null, account: boolean): void {
  try {
    if (slugs) localStorage.setItem(KEY, JSON.stringify(slugs));
    else localStorage.removeItem(KEY);
    if (account) localStorage.setItem(ACCOUNT_KEY, '1');
    else localStorage.removeItem(ACCOUNT_KEY);
  } catch {
    return;
  }
  for (const listener of listeners) listener();
}

function onAccount(): boolean {
  try {
    return localStorage.getItem(ACCOUNT_KEY) === '1';
  } catch {
    return false;
  }
}

/** The account is changed in the order the shopper acted. */
let queue: Promise<unknown> = Promise.resolve();

function toAccount(task: () => Promise<void>): Promise<void> {
  // A failed call leaves the browser's copy; the next refresh shows what the account has.
  const run = queue.then(task).catch(() => undefined);
  queue = run;
  return run;
}

const add = (slugs: readonly string[]) =>
  fetch(API, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ slugs }),
  });

async function adopt(res: Response): Promise<void> {
  // The session ended: the list belongs to the account, so it does not stay behind.
  if (res.status === 401) return write(null, false);
  if (!res.ok) return;
  const { slugs } = (await res.json()) as { slugs?: unknown };
  if (Array.isArray(slugs)) write(slugs as string[], true);
}

/** Call after signing in: what was saved as a guest joins the account's list. */
export const mergeWishlist = () => toAccount(async () => adopt(await add(read())));

/** Brings in what the account holds, for example saved on another device. */
export const refreshWishlist = () =>
  toAccount(async () => {
    if (onAccount()) await adopt(await fetch(API));
  });

/** Call after signing out or deleting the account. */
export function forgetWishlist(): void {
  if (onAccount()) write(null, false);
}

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
  if (onAccount()) {
    void toAccount(async () => {
      const res = current.includes(slug)
        ? await fetch(`${API}/${encodeURIComponent(slug)}`, { method: 'DELETE' })
        : await add([slug]);
      if (res.status === 401) write(null, false);
    });
  }
  for (const listener of listeners) listener();
}
