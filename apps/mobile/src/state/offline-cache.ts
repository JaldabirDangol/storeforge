/**
 * A tiny offline copy of the last good cart and wishlist answers, so those screens can show
 * something (read only) without a connection. Only whole API responses are stored, never
 * anything the app computed. Stored per store id in AsyncStorage (not secret: no tokens here).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { env } from '../config/env';

export type CacheName = 'cart' | 'wishlist';

export interface Cached<T> {
  data: T;
  /** When the API sent it (ms since epoch), to show "Last updated ..." offline. */
  savedAt: number;
}

const keyOf = (name: CacheName) => `storeforge.cache.${env.storeId || 'x'}.${name}`;

export async function readCache<T>(name: CacheName): Promise<Cached<T> | null> {
  try {
    const raw = await AsyncStorage.getItem(keyOf(name));
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<Cached<T>>;
    if (typeof value.savedAt !== 'number' || value.data === undefined) return null;
    return { data: value.data, savedAt: value.savedAt };
  } catch {
    return null;
  }
}

export async function writeCache<T>(name: CacheName, data: T, savedAt = Date.now()): Promise<void> {
  try {
    await AsyncStorage.setItem(keyOf(name), JSON.stringify({ data, savedAt }));
  } catch {
    // Storage full or unavailable: the screen still has the live data.
  }
}

export async function clearCache(name?: CacheName): Promise<void> {
  const names: CacheName[] = name ? [name] : ['cart', 'wishlist'];
  try {
    await AsyncStorage.multiRemove(names.map(keyOf));
  } catch {
    // Nothing to do.
  }
}
