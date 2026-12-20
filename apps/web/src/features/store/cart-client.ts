import type { Cart } from '@storeforge/contracts';
import { useSyncExternalStore } from 'react';
import { track } from './activity';

/**
 * The shopper's cart, called from the browser so the cart cookie stays same-origin. The last
 * answer is shared by the header badge, the drawer and the bag page.
 */

/** `undefined` until the first answer, `null` when it could not be loaded. */
export type LoadedCart = Cart | null | undefined;

let cart: LoadedCart;
let drawerOpen = false;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function publish(next: LoadedCart): void {
  cart = next;
  notify();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useCart = (): LoadedCart =>
  useSyncExternalStore(
    subscribe,
    () => cart,
    () => undefined,
  );

export const useBagCount = (): number =>
  useSyncExternalStore(
    subscribe,
    () => cart?.itemCount ?? 0,
    () => 0,
  );

export const useBagOpen = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => drawerOpen,
    () => false,
  );

export function setBagOpen(open: boolean): void {
  drawerOpen = open;
  notify();
}

/** `null` when the request fails; the caller says so in words. */
async function send(path: string, method: string, body?: unknown): Promise<Cart | null> {
  try {
    const res = await fetch(`/api/v1/store/cart${path}`, {
      method,
      ...(body
        ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
        : {}),
    });
    return res.ok ? ((await res.json()) as Cart) : null;
  } catch {
    return null;
  }
}

type Event = Parameters<typeof track>[0];

/** Changes run one after another, so each answer is newer than the one before it. */
let queue: Promise<unknown> = Promise.resolve();
let changes = 0;

/** `shown` holds the answer back until an animation that depends on the old cart has ended. */
function change(
  path: string,
  method: string,
  body?: unknown,
  { shown, event }: { shown?: Promise<void> | undefined; event?: Event | undefined } = {},
) {
  changes += 1;
  const run = queue.then(async () => {
    const next = await send(path, method, body);
    await shown;
    if (next) {
      publish(next);
      if (event) track(event);
    }
    return next;
  });
  queue = run;
  return run;
}

let loading: Promise<Cart | null> | null = null;

async function load(): Promise<Cart | null> {
  await queue;
  const at = changes;
  const next = await send('', 'GET');
  // A change made meanwhile has the newer answer. A failed refresh keeps what is on screen.
  if (changes === at || cart === undefined) publish(next ?? cart ?? null);
  return next;
}

/** Callers that ask at the same time share one request. */
export function fetchCart(): Promise<Cart | null> {
  loading ??= load().finally(() => {
    loading = null;
  });
  return loading;
}

export const addCartItem = (variantId: string, quantity = 1) =>
  change('/items', 'POST', { variantId, quantity }, { event: { type: 'cart_add', variantId } });
export const setCartQuantity = (itemId: string, quantity: number) =>
  change(`/items/${itemId}`, 'PATCH', { quantity });
export function removeCartItem(itemId: string, shown?: Promise<void>) {
  const variantId = cart?.lines.find((l) => l.id === itemId)?.variantId;
  return change(`/items/${itemId}`, 'DELETE', undefined, {
    shown,
    event: variantId ? { type: 'cart_remove', variantId } : undefined,
  });
}
