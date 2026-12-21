/**
 * Orders placed as a guest on this device, with the access token that opens each one
 * (`GET /store/orders/{id}` with `X-Order-Token`). The token is a secret, so the list lives in
 * secure storage (expo-secure-store), never in AsyncStorage. The API accepts a token for 30
 * days, so older entries are dropped; the newest 20 are kept.
 *
 * @example
 * await guestOrders.add({ orderId, number, accessToken, placedAt: new Date().toISOString() });
 * const order = await guestOrders.get(orderId); // { ..., accessToken } or null
 * const all = await guestOrders.list(); // newest first
 */
import * as SecureStore from 'expo-secure-store';
import { env } from '@/config/env';

export interface GuestOrder {
  orderId: string;
  number: number;
  accessToken: string;
  /** ISO 8601, when the app placed it. */
  placedAt: string;
}

/** How long the API accepts an order's access token. */
export const GUEST_ORDER_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const GUEST_ORDER_LIMIT = 20;

const KEY = `storeforge.guestOrders.${env.storeId.replace(/[^\w.-]/g, '') || 'x'}`;
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

type Listener = () => void;
const listeners = new Set<Listener>();
let cache: GuestOrder[] | null = null;
let loading: Promise<GuestOrder[]> | null = null;
/** Writes run one after another so two quick adds cannot lose one. */
let queue: Promise<unknown> = Promise.resolve();

function isGuestOrder(value: unknown): value is GuestOrder {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.orderId === 'string' &&
    typeof v.number === 'number' &&
    typeof v.accessToken === 'string' &&
    typeof v.placedAt === 'string'
  );
}

function fresh(list: GuestOrder[], now = Date.now()): GuestOrder[] {
  return list
    .filter((o) => {
      const at = Date.parse(o.placedAt);
      return Number.isFinite(at) && now - at < GUEST_ORDER_TTL_MS;
    })
    .sort((a, b) => Date.parse(b.placedAt) - Date.parse(a.placedAt))
    .slice(0, GUEST_ORDER_LIMIT);
}

async function read(): Promise<GuestOrder[]> {
  if (cache) return cache;
  loading ??= (async () => {
    let list: GuestOrder[] = [];
    try {
      const raw = await SecureStore.getItemAsync(KEY, OPTIONS);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) list = parsed.filter(isGuestOrder);
    } catch {
      // Unreadable keychain or a damaged value: start with none.
    }
    cache = fresh(list);
    loading = null;
    return cache;
  })();
  return loading;
}

async function write(list: GuestOrder[]): Promise<void> {
  cache = fresh(list);
  for (const listener of listeners) listener();
  try {
    if (cache.length > 0) await SecureStore.setItemAsync(KEY, JSON.stringify(cache), OPTIONS);
    else await SecureStore.deleteItemAsync(KEY, OPTIONS);
  } catch {
    // The keychain can be unavailable for a moment; the list stays in memory for this run.
  }
}

function serial<T>(task: () => Promise<T>): Promise<T> {
  const next = queue.then(task, task);
  queue = next.catch(() => undefined);
  return next;
}

export const guestOrders = {
  /** Guest orders on this device whose token still works, newest first. */
  async list(): Promise<GuestOrder[]> {
    return [...fresh(await read())];
  },
  async get(orderId: string): Promise<GuestOrder | null> {
    return fresh(await read()).find((o) => o.orderId === orderId) ?? null;
  },
  /** Adds or replaces the order with this id. */
  add(order: GuestOrder): Promise<void> {
    return serial(async () => {
      const list = await read();
      await write([order, ...list.filter((o) => o.orderId !== order.orderId)]);
    });
  },
  remove(orderId: string): Promise<void> {
    return serial(async () => {
      const list = await read();
      if (!list.some((o) => o.orderId === orderId)) return;
      await write(list.filter((o) => o.orderId !== orderId));
    });
  },
  /** Called after every change; returns an unsubscribe function. */
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** Tests only: forget the in-memory copy. */
  resetForTests(): void {
    cache = null;
    loading = null;
    queue = Promise.resolve();
    listeners.clear();
  },
};
