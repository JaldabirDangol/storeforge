/**
 * The shopper's recent searches, kept on this device only (AsyncStorage, per store). Words only:
 * like the API, anything that looks like an email address or a phone number is not kept.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';
import { env } from '@/config/env';

export const RECENT_LIMIT = 8;
const key = () => `storeforge.recent-searches.${env.storeId || 'x'}`;

let items: readonly string[] = [];
let loaded = false;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit(next: readonly string[]) {
  items = next;
  for (const listener of listeners) listener();
  void AsyncStorage.setItem(key(), JSON.stringify(next)).catch(() => undefined);
}

/** Not kept: an `@`, or five or more digits (docs/architecture/recommendations.md). */
export function isKeepable(term: string): boolean {
  return !term.includes('@') && (term.match(/\d/g)?.length ?? 0) < 5;
}

export const recentSearches = {
  get: (): readonly string[] => items,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  load(): Promise<void> {
    if (loaded) return Promise.resolve();
    loading ??= AsyncStorage.getItem(key())
      .then((raw) => {
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) {
          items = parsed.filter((v): v is string => typeof v === 'string').slice(0, RECENT_LIMIT);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        loaded = true;
        for (const listener of listeners) listener();
      });
    return loading;
  },
  add(term: string) {
    const words = term.trim().replace(/\s+/g, ' ').slice(0, 100);
    if (!words || !isKeepable(words)) return;
    const lower = words.toLowerCase();
    emit([words, ...items.filter((v) => v.toLowerCase() !== lower)].slice(0, RECENT_LIMIT));
  },
  remove(term: string) {
    emit(items.filter((v) => v !== term));
  },
  clear() {
    emit([]);
  },
  resetForTests() {
    items = [];
    loaded = false;
    loading = null;
  },
};

export function useRecentSearches(): readonly string[] {
  useEffect(() => void recentSearches.load(), []);
  return useSyncExternalStore(recentSearches.subscribe, recentSearches.get, recentSearches.get);
}
