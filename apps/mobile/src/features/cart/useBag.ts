/**
 * The bag's actions on top of the shared cart hooks (src/data/cart.ts): optimistic quantities,
 * removal with an Undo toast (puts the same variant and quantity back), and "Save for later"
 * (adds the product to the wishlist, then removes the line). Every amount on screen stays the
 * API's; a removed line hides at once and the API's answer replaces the cart.
 */
import { useIsMutating } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { isApiError, isNetworkError, type CartLine } from '@/api';
import {
  useAddToCart,
  useAddToWishlist,
  useCart,
  usePendingCartQuantities,
  useRemoveCartItem,
  useUpdateCartItem,
} from '@/data';
import { useToast } from '@/ui';
import { canUndoRemove } from './line-status';

function failure(error: unknown, fallback: string): string {
  if (isNetworkError(error)) return 'No connection. Your bag was not changed.';
  if (isApiError(error)) {
    if (error.isRateLimited) return 'Too many changes at once. Wait a moment and try again.';
    if (error.code === 'INSUFFICIENT_STOCK' || error.code === 'ITEM_UNAVAILABLE') {
      return error.detail ?? error.title;
    }
    if (error.code === 'CART_FULL') return error.detail ?? 'Your bag is full.';
  }
  return fallback;
}

export function useBag() {
  const cartQuery = useCart();
  const toast = useToast();
  const pending = usePendingCartQuantities();
  const update = useUpdateCartItem();
  const remove = useRemoveCartItem();
  const add = useAddToCart();
  const saveToWishlist = useAddToWishlist();
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const busyCount = useIsMutating({ predicate: (m) => m.options.scope?.id === 'cart' });

  const { cart } = cartQuery;
  const lines = useMemo(
    () => (cart?.lines ?? []).filter((line) => !hidden.has(line.id)),
    [cart, hidden],
  );

  // Forget hidden ids once the API's cart no longer has them.
  useEffect(() => {
    if (!cart || hidden.size === 0) return;
    const present = new Set(cart.lines.map((l) => l.id));
    if ([...hidden].some((id) => !present.has(id))) {
      setHidden((current) => new Set([...current].filter((id) => present.has(id))));
    }
  }, [cart, hidden]);

  const hide = (id: string, on: boolean) =>
    setHidden((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const setQuantity = useCallback(
    (line: CartLine, quantity: number) => {
      update.mutate(
        { itemId: line.id, quantity },
        {
          onError: (error) =>
            toast.show({
              message: failure(error, 'The quantity could not be changed. Try again.'),
              tone: 'danger',
            }),
        },
      );
    },
    [update, toast],
  );

  const undo = useCallback(
    async (line: CartLine) => {
      if (!line.variantId) return;
      try {
        await add.mutateAsync({ variantId: line.variantId, quantity: line.quantity });
      } catch (error) {
        toast.show({
          message: failure(error, `${line.productTitle} could not be put back. Try again.`),
          tone: 'danger',
        });
      }
    },
    [add, toast],
  );

  const removeLine = useCallback(
    async (line: CartLine) => {
      hide(line.id, true);
      try {
        await remove.mutateAsync({ itemId: line.id });
      } catch (error) {
        hide(line.id, false);
        toast.show({
          message: failure(error, `${line.productTitle} could not be removed. Try again.`),
          tone: 'danger',
        });
        return;
      }
      toast.show({
        message: `${line.productTitle} removed from your bag`,
        ...(canUndoRemove(line)
          ? { action: { label: 'Undo', onPress: () => void undo(line) } }
          : {}),
      });
    },
    [remove, toast, undo],
  );

  const saveForLater = useCallback(
    async (line: CartLine) => {
      if (!line.productSlug) return;
      hide(line.id, true);
      try {
        await saveToWishlist.mutateAsync(line.productSlug);
      } catch (error) {
        hide(line.id, false);
        toast.show({
          message: failure(error, `${line.productTitle} could not be saved. Try again.`),
          tone: 'danger',
        });
        return;
      }
      try {
        await remove.mutateAsync({ itemId: line.id });
      } catch {
        hide(line.id, false);
        toast.show({
          message: `${line.productTitle} is in your wishlist, but it is still in your bag.`,
        });
        return;
      }
      toast.show({
        message: `${line.productTitle} moved to your wishlist`,
        tone: 'success',
        action: { label: 'View', onPress: () => router.navigate('/wishlist') },
      });
    },
    [saveToWishlist, remove, toast],
  );

  return {
    ...cartQuery,
    lines,
    pending,
    /** A cart change is on its way: totals are about to change. */
    saving: busyCount > 0,
    setQuantity,
    removeLine,
    saveForLater,
    undo,
  };
}

export type Bag = ReturnType<typeof useBag>;
