/**
 * A guest's wishlist: product slugs kept on this device only (as the web keeps it in the
 * browser). At sign-in it is merged into the account with `POST /store/me/wishlist { slugs }`
 * and then cleared here; a signed-in shopper's list lives on the server.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { env } from '../config/env';

/** The server keeps at most 50; the device keeps the same. */
export const WISHLIST_LIMIT = 50;
const KEY = `storeforge.wishlist.${env.storeId || 'x'}`;
const EMPTY: readonly string[] = [];

let slugs: readonly string[] = EMPTY;
let loaded: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

async function save(next: readonly string[]): Promise<void> {
  slugs = next;
  emit();
  try {
    if (next.length > 0) await AsyncStorage.setItem(KEY, JSON.stringify(next));
    else await AsyncStorage.removeItem(KEY);
  } catch {
    // Kept in memory for this run.
  }
}

export const guestWishlist = {
  load(): Promise<void> {
    loaded ??= (async () => {
      try {
        const raw = await AsyncStorage.getItem(KEY);
        const value: unknown = JSON.parse(raw ?? '[]');
        if (Array.isArray(value)) {
          slugs = value.filter((v): v is string => typeof v === 'string').slice(0, WISHLIST_LIMIT);
        }
      } catch {
        slugs = EMPTY;
      }
      emit();
    })();
    return loaded;
  },
  get: (): readonly string[] => slugs,
  /** Newest first, as on the web. */
  add: (slug: string) => save([slug, ...slugs.filter((s) => s !== slug)].slice(0, WISHLIST_LIMIT)),
  remove: (slug: string) => save(slugs.filter((s) => s !== slug)),
  clear: () => save(EMPTY),
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  resetForTests(): void {
    slugs = EMPTY;
    loaded = null;
    listeners.clear();
  },
};
