import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { Cart, Wishlist } from '../api/types';
import { readCache } from './offline-cache';
import { queryKeys } from './query-keys';
import { useSession } from './session';

/**
 * At start, puts the last good cart and (signed in) wishlist answers into the query cache with
 * their original time, so they show at once, count as stale and are refetched when online.
 * Renders nothing.
 */
export function OfflineSeed() {
  const queryClient = useQueryClient();
  const { status } = useSession();

  useEffect(() => {
    if (status === 'loading') return;
    let live = true;
    void (async () => {
      const cart = await readCache<Cart>('cart');
      if (live && cart && !queryClient.getQueryData(queryKeys.cart)) {
        queryClient.setQueryData(queryKeys.cart, cart.data, { updatedAt: cart.savedAt });
      }
      if (status !== 'signedIn') return;
      const wishlist = await readCache<Wishlist>('wishlist');
      if (live && wishlist && !queryClient.getQueryData(queryKeys.wishlist)) {
        queryClient.setQueryData(queryKeys.wishlist, wishlist.data, {
          updatedAt: wishlist.savedAt,
        });
      }
    })();
    return () => {
      live = false;
    };
  }, [status, queryClient]);

  return null;
}
