/**
 * A device setting that is on or off (biometric unlock, push notifications), kept in AsyncStorage
 * per store id. Not secret: it only says whether a feature is turned on. Read once at start into
 * memory so components can read it synchronously (`useFlag`).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';
import { env } from '@/config/env';

/** `unknown` until the stored value has been read. */
export type FlagState = 'unknown' | 'on' | 'off';

export interface FlagStore {
  /** Reads the stored value. Safe to call more than once. */
  load(): Promise<boolean>;
  state(): FlagState;
  get(): boolean;
  set(on: boolean): Promise<void>;
  subscribe(listener: () => void): () => void;
  /** Tests only. */
  resetForTests(): void;
}

export function createFlagStore(name: string): FlagStore {
  const key = `storeforge.${name}.${env.storeId || 'x'}`;
  let state: FlagState = 'unknown';
  let touched = false;
  let loading: Promise<unknown> | null = null;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((listener) => listener());

  return {
    load() {
      loading ??= (async () => {
        let stored: string | null = null;
        try {
          stored = await AsyncStorage.getItem(key);
        } catch {
          // Unreadable storage: the feature stays off.
        }
        // A change made while loading wins over the stored value.
        if (!touched) state = stored === '1' ? 'on' : 'off';
        emit();
      })().then(() => state === 'on');
      // Later calls answer with the value as it is now, not as it was read.
      return loading.then(() => state === 'on');
    },
    state: () => state,
    get: () => state === 'on',
    async set(on) {
      touched = true;
      const next: FlagState = on ? 'on' : 'off';
      if (next !== state) {
        state = next;
        emit();
      }
      try {
        if (on) await AsyncStorage.setItem(key, '1');
        else await AsyncStorage.removeItem(key);
      } catch {
        // Kept in memory for this run.
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    resetForTests() {
      state = 'unknown';
      touched = false;
      loading = null;
      listeners.clear();
    },
  };
}

/** The flag's state, re-rendering when it changes. Starts loading it on first use. */
export function useFlag(store: FlagStore): FlagState {
  const state = useSyncExternalStore(store.subscribe, store.state, store.state);
  useEffect(() => {
    void store.load();
  }, [store]);
  return state;
}
