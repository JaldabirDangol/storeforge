/**
 * The wishlist: product slugs. Signed in, the account holds it (`/store/me/wishlist`); as a
 * guest, the device does (src/state/guest-wishlist.ts), and the SessionProvider merges it into
 * the account at sign-in with `POST { slugs }`, as the web does.
 */
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';
import { api } from '../api/client';
import { unwrap } from '../api/errors';
import type { Wishlist } from '../api/types';
import { guestWishlist } from '../state/guest-wishlist';
import { useIsOffline } from '../state/network';
import { writeCache } from '../state/offline-cache';
import { queryKeys } from '../state/query-keys';
import { useSession } from '../state/session';

const SCOPE = { id: 'wishlist' };
const EMPTY: readonly string[] = [];

function adopt(queryClient: QueryClient, list: Wishlist): Wishlist {
  queryClient.setQueryData(queryKeys.wishlist, list);
  void writeCache('wishlist', list);
  return list;
}

/** Shows the heart's new state at once; the server's answer (or a refetch) replaces it. */
async function optimistic(
  queryClient: QueryClient,
  change: (slugs: readonly string[]) => string[],
): Promise<{ previous: Wishlist | undefined }> {
  await queryClient.cancelQueries({ queryKey: queryKeys.wishlist });
  const previous = queryClient.getQueryData<Wishlist>(queryKeys.wishlist);
  if (previous) queryClient.setQueryData(queryKeys.wishlist, { slugs: change(previous.slugs) });
  return { previous };
}

function restore(
  queryClient: QueryClient,
  context: { previous: Wishlist | undefined } | undefined,
) {
  if (context?.previous) queryClient.setQueryData(queryKeys.wishlist, context.previous);
  void queryClient.invalidateQueries({ queryKey: queryKeys.wishlist });
}

function useGuestSlugs(): readonly string[] {
  return useSyncExternalStore(guestWishlist.subscribe, guestWishlist.get, guestWishlist.get);
}

export interface WishlistValue {
  /** Newest first. */
  slugs: readonly string[];
  /** `account` when signed in, `device` for a guest. */
  source: 'account' | 'device';
  has: (slug: string) => boolean;
  count: number;
  isLoading: boolean;
  isOffline: boolean;
  error: unknown;
  refetch: () => void;
}

export function useWishlist(): WishlistValue {
  const { isSignedIn } = useSession();
  const isOffline = useIsOffline();
  const queryClient = useQueryClient();
  const guest = useGuestSlugs();
  const query = useQuery<Wishlist>({
    queryKey: queryKeys.wishlist,
    queryFn: async () => adopt(queryClient, await unwrap(api.GET('/api/v1/store/me/wishlist'))),
    enabled: isSignedIn,
  });
  const slugs = isSignedIn ? (query.data?.slugs ?? EMPTY) : guest;
  const has = useCallback((slug: string) => slugs.includes(slug), [slugs]);
  return {
    slugs,
    source: isSignedIn ? 'account' : 'device',
    has,
    count: slugs.length,
    isLoading: isSignedIn && query.isLoading,
    isOffline,
    error: isSignedIn ? query.error : null,
    refetch: () => void query.refetch(),
  };
}

export function useAddToWishlist() {
  const { isSignedIn } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    scope: SCOPE,
    mutationFn: async (slug: string): Promise<void> => {
      if (!isSignedIn) return guestWishlist.add(slug);
      adopt(
        queryClient,
        await unwrap(api.POST('/api/v1/store/me/wishlist', { body: { slugs: [slug] } })),
      );
    },
    onMutate: (slug) =>
      isSignedIn
        ? optimistic(queryClient, (slugs) => [slug, ...slugs.filter((s) => s !== slug)])
        : undefined,
    onError: (_error, _slug, context) => restore(queryClient, context),
  });
}

export function useRemoveFromWishlist() {
  const { isSignedIn } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    scope: SCOPE,
    mutationFn: async (slug: string): Promise<void> => {
      if (!isSignedIn) return guestWishlist.remove(slug);
      await unwrap(api.DELETE('/api/v1/store/me/wishlist/{slug}', { params: { path: { slug } } }));
    },
    onMutate: (slug) =>
      isSignedIn ? optimistic(queryClient, (slugs) => slugs.filter((s) => s !== slug)) : undefined,
    onError: (_error, _slug, context) => restore(queryClient, context),
    // The DELETE answers 204, so the list is read again rather than kept as edited here.
    onSettled: () =>
      isSignedIn ? queryClient.invalidateQueries({ queryKey: queryKeys.wishlist }) : undefined,
  });
}

/** For a heart button: adds or removes, and reports the new state. */
export function useToggleWishlist() {
  const { has } = useWishlist();
  const add = useAddToWishlist();
  const remove = useRemoveFromWishlist();
  const toggle = useCallback(
    async (slug: string): Promise<boolean> => {
      if (has(slug)) {
        await remove.mutateAsync(slug);
        return false;
      }
      await add.mutateAsync(slug);
      return true;
    },
    [has, add, remove],
  );
  return { toggle, isPending: add.isPending || remove.isPending };
}
