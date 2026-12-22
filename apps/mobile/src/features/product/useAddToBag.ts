/**
 * Adds the chosen variant to the bag (useAddToCart) and says what happened in a toast: the API's
 * own words for stock problems (409 INSUFFICIENT_STOCK, ITEM_UNAVAILABLE), and "View bag" when
 * it worked. "Buy now" adds, then opens checkout only when the line is ready.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { isApiError, type Cart } from '@/api';
import { useAddToCart } from '@/data';
import { describeError, notifyHaptic, useToast } from '@/ui';

export type AddResult = { ok: true; cart: Cart } | { ok: false; message: string };

export function addErrorMessage(error: unknown): string {
  if (isApiError(error)) {
    if (error.code === 'INSUFFICIENT_STOCK') {
      return error.detail ?? 'There is not enough stock for that many.';
    }
    if (error.code === 'ITEM_UNAVAILABLE') return 'This item is no longer available.';
  }
  const { title, message } = describeError(error);
  return `${title}. ${message}`;
}

export function useAddToBag() {
  const add = useAddToCart();
  const toast = useToast();
  const [pending, setPending] = useState<'add' | 'buy' | null>(null);

  async function run(variantId: string, quantity: number): Promise<AddResult> {
    try {
      const cart = await add.mutateAsync({ variantId, quantity });
      const line = cart.lines.find((l) => l.variantId === variantId);
      if (line && line.status !== 'ok') {
        return {
          ok: false,
          message:
            line.status === 'unavailable'
              ? 'This item is no longer available.'
              : line.availableQuantity
                ? `Only ${line.availableQuantity} left. Your bag has more than that.`
                : 'There is not enough stock for that many.',
        };
      }
      return { ok: true, cart };
    } catch (error) {
      return { ok: false, message: addErrorMessage(error) };
    }
  }

  async function addToBag(variantId: string, quantity: number) {
    if (pending) return;
    setPending('add');
    const result = await run(variantId, quantity);
    setPending(null);
    if (result.ok) {
      notifyHaptic('success');
      const n = result.cart.itemCount;
      toast.show({
        message: `Added to your bag (${n} ${n === 1 ? 'item' : 'items'})`,
        tone: 'success',
        action: { label: 'View bag', onPress: () => router.navigate('/cart') },
      });
    } else {
      notifyHaptic('error');
      toast.show({ message: result.message, tone: 'danger' });
    }
  }

  async function buyNow(variantId: string, quantity: number) {
    if (pending) return;
    setPending('buy');
    const result = await run(variantId, quantity);
    setPending(null);
    if (result.ok) {
      router.push('/checkout');
    } else {
      notifyHaptic('error');
      toast.show({ message: result.message, tone: 'danger' });
    }
  }

  return { addToBag, buyNow, pending };
}
