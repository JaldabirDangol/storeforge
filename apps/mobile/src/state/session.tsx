/**
 * The shopper's session. The bearer token comes from the native sign-in verify calls
 * (`POST /store/auth/verify` or `/auth/phone/verify` with `X-Client: native`, which the API
 * middleware adds), is kept in secure storage, and is sent as `Authorization: Bearer` by the API
 * client. The profile is `GET /store/me`.
 *
 * @example
 * const { status, customer, signIn, signOut } = useSession();
 * // after a successful verify call:
 * await signIn(result.token!, result.customer);
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { api, onSessionExpired } from '../api/client';
import { unwrap } from '../api/errors';
import type { ShopperProfile, Wishlist } from '../api/types';
import { guestWishlist } from './guest-wishlist';
import { clearCache, writeCache } from './offline-cache';
import { queryKeys } from './query-keys';
import { tokens } from './token-store';

export type SessionStatus = 'loading' | 'signedOut' | 'signedIn';

export interface SessionValue {
  status: SessionStatus;
  isSignedIn: boolean;
  /** The bearer token, for the rare screen that needs it (a WebView header). */
  token: string | null;
  /** `GET /store/me`; null while loading or signed out. */
  customer: ShopperProfile | null;
  /** True after the API answered 401 to a signed-in request; cleared by the next sign-in. */
  expired: boolean;
  /**
   * Saves the session from a verify call, merges the guest wishlist into the account and
   * refetches the cart (the server may have joined the guest cart to the account).
   */
  signIn: (token: string, customer: ShopperProfile) => Promise<void>;
  /** Ends the session on the server (best effort) and clears every local trace of it. */
  signOut: () => Promise<void>;
  /** Refetches `GET /store/me`, e.g. after editing the profile. */
  refreshCustomer: () => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

function useTokens() {
  return useSyncExternalStore(
    tokens.subscribe,
    () => tokens.session(),
    () => tokens.session(),
  );
}

/** Merges the device's guest list into the account and caches the merged answer. */
async function mergeGuestWishlist(): Promise<Wishlist | null> {
  await guestWishlist.load();
  const slugs = [...guestWishlist.get()];
  if (slugs.length === 0) return null;
  const merged = await unwrap(api.POST('/api/v1/store/me/wishlist', { body: { slugs } }));
  await guestWishlist.clear();
  return merged;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const token = useTokens();
  const [ready, setReady] = useState(false);
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    let live = true;
    void Promise.all([tokens.load(), guestWishlist.load()]).then(() => {
      if (live) setReady(true);
    });
    return () => {
      live = false;
    };
  }, []);

  const clearLocal = useCallback(async () => {
    await tokens.setSession(null);
    // The cart token can point at the account's cart: a signed-out device starts a new one.
    await tokens.setCart(null);
    queryClient.removeQueries({ queryKey: ['me'] });
    queryClient.removeQueries({ queryKey: queryKeys.cart });
    await clearCache();
  }, [queryClient]);

  // A 401 to a signed-in request: the session ended on the server.
  useEffect(
    () =>
      onSessionExpired((sent) => {
        if (sent !== tokens.session()) return;
        setExpired(true);
        void clearLocal();
      }),
    [clearLocal],
  );

  const me = useQuery({
    queryKey: queryKeys.me,
    queryFn: () => unwrap(api.GET('/api/v1/store/me')),
    enabled: ready && token !== null,
    staleTime: 5 * 60_000,
  });

  const signIn = useCallback(
    async (nextToken: string, customer: ShopperProfile) => {
      setExpired(false);
      await tokens.setSession(nextToken);
      queryClient.setQueryData(queryKeys.me, customer);
      try {
        const merged = await mergeGuestWishlist();
        if (merged) {
          queryClient.setQueryData(queryKeys.wishlist, merged);
          await writeCache('wishlist', merged);
        }
      } catch {
        // The guest list stays on the device and is merged at the next sign-in.
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.wishlist });
      await queryClient.invalidateQueries({ queryKey: queryKeys.cart });
    },
    [queryClient],
  );

  const signOut = useCallback(async () => {
    if (tokens.session()) {
      try {
        await unwrap(api.POST('/api/v1/store/auth/logout'));
      } catch {
        // Offline or already ended: the local session is cleared anyway.
      }
    }
    setExpired(false);
    await clearLocal();
  }, [clearLocal]);

  const refreshCustomer = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.me });
  }, [queryClient]);

  const value = useMemo<SessionValue>(() => {
    const status: SessionStatus = !ready ? 'loading' : token ? 'signedIn' : 'signedOut';
    return {
      status,
      isSignedIn: status === 'signedIn',
      token,
      customer: token ? (me.data ?? null) : null,
      expired,
      signIn,
      signOut,
      refreshCustomer,
    };
  }, [ready, token, me.data, expired, signIn, signOut, refreshCustomer]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside <SessionProvider>');
  return value;
}
