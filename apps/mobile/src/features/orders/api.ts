/**
 * Orders: the signed-in shopper's history (`/store/me/orders`) and one order, read either from the
 * account or, for a guest, with the order's access token (`GET /store/orders/{id}` with
 * `X-Order-Token`). Cancel and reorder exist for account orders only.
 */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ORDER_TOKEN_HEADER } from '@storeforge/contracts';
import {
  ApiError,
  api,
  isApiError,
  unwrap,
  type Cart,
  type ShopperOrderPage,
  type StoreOrder,
  type components,
} from '@/api';
import { queryKeys, useSession, writeCache } from '@/state';
import { deviceOrderToken } from './device-orders';

export type ReorderResult = components['schemas']['ReorderResult'];

/** How an order is read: from the account, or with its access token (a guest's order). */
export type OrderAccess = { kind: 'account' } | { kind: 'guest'; token: string };

export interface OrderView {
  order: StoreOrder;
  access: OrderAccess;
}

const PAGE_SIZE = 20;

export const orderKeys = {
  list: [...queryKeys.orders, 'list'] as const,
  /** Under `queryKeys.order(id)`, so invalidating that key (after paying) refetches it. */
  view: (id: string, via: 'link' | 'auto') => [...queryKeys.order(id), 'view', via] as const,
};

/** Thrown when a signed-out shopper opens an order this phone has no token for. */
export function noAccessError(): ApiError {
  return new ApiError({
    kind: 'http',
    status: 404,
    code: 'ORDER_NOT_ON_DEVICE',
    title: 'Order not found',
    detail: 'Sign in to see the orders in your account.',
  });
}

export function guestHeaders(token: string): Record<string, string> {
  return { [ORDER_TOKEN_HEADER]: token };
}

export function fetchAccountOrder(id: string): Promise<StoreOrder> {
  return unwrap(api.GET('/api/v1/store/me/orders/{id}', { params: { path: { id } } }));
}

export function fetchGuestOrder(id: string, token: string): Promise<StoreOrder> {
  return unwrap(
    api.GET('/api/v1/store/orders/{orderId}', {
      params: { path: { orderId: id } },
      headers: guestHeaders(token),
    }),
  );
}

/**
 * Decides how to read an order:
 * - a `token` (from a link) reads it as a guest;
 * - signed in, the account; if the account does not have it (a guest order with another email),
 *   a token saved on this phone;
 * - signed out, a token saved on this phone, or no access.
 */
export async function loadOrder(
  id: string,
  token: string | null,
  signedIn: boolean,
): Promise<OrderView> {
  if (token) return { order: await fetchGuestOrder(id, token), access: { kind: 'guest', token } };
  if (signedIn) {
    try {
      return { order: await fetchAccountOrder(id), access: { kind: 'account' } };
    } catch (error) {
      if (!(isApiError(error) && error.isNotFound)) throw error;
      const saved = await deviceOrderToken(id);
      if (!saved) throw error;
      return { order: await fetchGuestOrder(id, saved), access: { kind: 'guest', token: saved } };
    }
  }
  const saved = await deviceOrderToken(id);
  if (!saved) throw noAccessError();
  return { order: await fetchGuestOrder(id, saved), access: { kind: 'guest', token: saved } };
}

export function useOrder(id: string, token: string | null) {
  const { isSignedIn, status } = useSession();
  return useQuery<OrderView>({
    queryKey: [...orderKeys.view(id, token ? 'link' : 'auto'), isSignedIn ? 'in' : 'out'],
    queryFn: () => loadOrder(id, token, isSignedIn),
    enabled: status !== 'loading' && id.length > 0,
  });
}

/** How returns and other order screens reach an order, without loading the order itself. */
export function useOrderAccess(id: string, token: string | null) {
  const { isSignedIn, status } = useSession();
  return useQuery<OrderAccess>({
    queryKey: ['order-access', id, token ? 'link' : 'auto', isSignedIn ? 'in' : 'out'],
    queryFn: async () => {
      if (token) return { kind: 'guest', token };
      if (isSignedIn) return { kind: 'account' };
      const saved = await deviceOrderToken(id);
      if (!saved) throw noAccessError();
      return { kind: 'guest', token: saved };
    },
    enabled: status !== 'loading' && id.length > 0,
    retry: false,
    staleTime: Infinity,
  });
}

export function useOrders() {
  const { isSignedIn } = useSession();
  return useInfiniteQuery({
    queryKey: orderKeys.list,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/v1/store/me/orders', {
          params: { query: { limit: PAGE_SIZE, ...(pageParam ? { cursor: pageParam } : {}) } },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last: ShopperOrderPage) => (last.page.hasMore ? last.page.nextCursor : null),
    enabled: isSignedIn,
  });
}

/** `POST /store/me/orders/{id}/cancel`: only while the order is pending (409 otherwise). */
export function useCancelOrder(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      unwrap(api.POST('/api/v1/store/me/orders/{id}/cancel', { params: { path: { id } } })),
    onSuccess: (order) => {
      queryClient.setQueriesData<OrderView>({ queryKey: queryKeys.order(id) }, (view) =>
        view && 'order' in view ? { ...view, order } : view,
      );
      void queryClient.invalidateQueries({ queryKey: orderKeys.list });
    },
    onError: () => queryClient.invalidateQueries({ queryKey: queryKeys.order(id) }),
  });
}

/** `POST /store/me/orders/{id}/reorder`: the bag as it is now, and what could not go in. */
export function useReorder(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      unwrap(api.POST('/api/v1/store/me/orders/{id}/reorder', { params: { path: { id } } })),
    onSuccess: (result: ReorderResult) => {
      const cart: Cart = result.cart;
      queryClient.setQueryData(queryKeys.cart, cart);
      void writeCache('cart', cart);
    },
  });
}
