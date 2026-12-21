/**
 * The two secrets the app holds: the shopper's bearer session token and the cart token. Both are
 * kept in the platform keychain / keystore (expo-secure-store), never in AsyncStorage, and read
 * into memory once at start so every request can add them synchronously.
 */
import * as SecureStore from 'expo-secure-store';
import { env } from '../config/env';

type Listener = () => void;

/** SecureStore keys allow only [A-Za-z0-9._-]; the store id keeps two stores' builds apart. */
const key = (name: string) => `storeforge.${name}.${env.storeId.replace(/[^\w.-]/g, '') || 'x'}`;
const SESSION_KEY = key('session');
const CART_KEY = key('cart');

const options: SecureStore.SecureStoreOptions = {
  // Readable after the first unlock, so a push opened from the lock screen can still call the API.
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

let session: string | null = null;
let cart: string | null = null;
/** Set once a token was written in this run: the stored value is then out of date. */
let sessionTouched = false;
let cartTouched = false;
let loaded: Promise<void> | null = null;
const listeners = new Set<Listener>();

function emit() {
  for (const listener of listeners) listener();
}

async function persist(name: string, value: string | null): Promise<void> {
  try {
    if (value) await SecureStore.setItemAsync(name, value, options);
    else await SecureStore.deleteItemAsync(name, options);
  } catch {
    // The keychain can be unavailable (device locked during a background task). The value stays
    // in memory for this run.
  }
}

export const tokens = {
  /** Reads both tokens from secure storage. Safe to call more than once. */
  load(): Promise<void> {
    loaded ??= (async () => {
      try {
        const [s, c] = await Promise.all([
          SecureStore.getItemAsync(SESSION_KEY, options),
          SecureStore.getItemAsync(CART_KEY, options),
        ]);
        // A sign-in or sign-out during loading wins over the stored value.
        if (!sessionTouched) session = s;
        if (!cartTouched) cart = c;
      } catch {
        // Unreadable keychain: start signed out, with no cart token.
      }
      emit();
    })();
    return loaded;
  },
  session: (): string | null => session,
  cart: (): string | null => cart,
  async setSession(token: string | null): Promise<void> {
    sessionTouched = true;
    if (token === session) return;
    session = token;
    emit();
    await persist(SESSION_KEY, token);
  },
  async setCart(token: string | null): Promise<void> {
    cartTouched = true;
    if (token === cart) return;
    cart = token;
    emit();
    await persist(CART_KEY, token);
  },
  /** Notified when either token changes (and once loading ends). */
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** Tests only: forget the in-memory state. */
  resetForTests(): void {
    session = null;
    cart = null;
    sessionTouched = false;
    cartTouched = false;
    loaded = null;
    listeners.clear();
  },
};
