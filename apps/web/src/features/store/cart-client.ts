import type { Cart } from '@storeforge/contracts';
import { useSyncExternalStore } from 'react';

/**
 * The shopper's cart, called from the browser so the cart cookie stays same-origin. The last
 * known item count is shared with the header badge.
 */
let count = 0;
const listeners = new Set<() => void>();

function publish(cart: Cart): Cart {
  count = cart.itemCount;
  for (const listener of listeners) listener();
  return cart;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useBagCount(): number {
  return useSyncExternalStore(
    subscribe,
    () => count,
    () => 0,
  );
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
    return res.ok ? publish((await res.json()) as Cart) : null;
  } catch {
    return null;
  }
}

export const fetchCart = () => send('', 'GET');
export const addCartItem = (variantId: string, quantity = 1) =>
  send('/items', 'POST', { variantId, quantity });
export const setCartQuantity = (itemId: string, quantity: number) =>
  send(`/items/${itemId}`, 'PATCH', { quantity });
export const removeCartItem = (itemId: string) => send(`/items/${itemId}`, 'DELETE');
