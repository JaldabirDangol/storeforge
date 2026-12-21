/**
 * Checkout and order calls. The server computes every amount; these only send who, where and
 * how, and hand back what the API answers.
 */
import { useQuery, type QueryClient } from '@tanstack/react-query';
import {
  api,
  unwrap,
  type CheckoutQuote,
  type CheckoutQuoteRequest,
  type CheckoutRequest,
  type CheckoutResult,
  type components,
  type SavedAddressList,
  type StoreOrder,
} from '@/api';
import { queryKeys } from '@/state/query-keys';
import { ORDER_TOKEN_HEADER } from './constants';
import { guestOrders } from './guest-orders';

export type SavedAddressCreate = components['schemas']['SavedAddressCreate'];

export const checkoutKeys = {
  quote: (request: CheckoutQuoteRequest, signedIn: boolean) =>
    ['checkout-quote', signedIn, request] as const,
  /** Under the shared addresses key, so the account screens' invalidations reach it. */
  addresses: [...queryKeys.addresses, 'checkout'] as const,
  guestOrder: (orderId: string) => ['guest-order', orderId] as const,
};

export function fetchQuote(body: CheckoutQuoteRequest): Promise<CheckoutQuote> {
  return unwrap(api.POST('/api/v1/store/checkout/quote', { body }));
}

/** Places the order. `key` is the attempt's Idempotency-Key: the same one for a retry. */
export function placeOrder(body: CheckoutRequest, key: string): Promise<CheckoutResult> {
  return unwrap(
    api.POST('/api/v1/store/checkout', { params: { header: { 'Idempotency-Key': key } }, body }),
  );
}

export function fetchAddresses(): Promise<SavedAddressList> {
  return unwrap(api.GET('/api/v1/store/me/addresses'));
}

export function createAddress(body: SavedAddressCreate): Promise<unknown> {
  return unwrap(api.POST('/api/v1/store/me/addresses', { body }));
}

/** A guest order with its access token, or one of the signed-in shopper's orders. */
export function fetchOrder(orderId: string, token: string | null): Promise<StoreOrder> {
  if (token) {
    return unwrap(
      api.GET('/api/v1/store/orders/{orderId}', {
        params: { path: { orderId } },
        headers: { [ORDER_TOKEN_HEADER]: token },
      }),
    );
  }
  return unwrap(api.GET('/api/v1/store/me/orders/{id}', { params: { path: { id: orderId } } }));
}

/**
 * The order's access token: the route's `token` param, or the one kept on this device for a
 * guest order. `undefined` while the device store is read.
 */
export function useOrderToken(orderId: string, param: string | undefined) {
  return useQuery({
    queryKey: ['guest-order-token', orderId, param ?? null],
    queryFn: async () => param || (await guestOrders.get(orderId))?.accessToken || null,
    staleTime: Infinity,
    gcTime: 60_000,
  });
}

/**
 * The order, by token (guest) or from the account (signed in, no token). `token` undefined
 * waits; null with no session cannot open it.
 */
export function useOrder(
  orderId: string,
  token: string | null | undefined,
  signedIn: boolean,
  options: { refetchInterval?: number | false } = {},
) {
  const byToken = Boolean(token);
  return useQuery<StoreOrder>({
    queryKey: byToken ? checkoutKeys.guestOrder(orderId) : queryKeys.order(orderId),
    queryFn: () => fetchOrder(orderId, token ?? null),
    enabled: Boolean(orderId) && token !== undefined && (byToken || signedIn),
    refetchInterval: options.refetchInterval ?? false,
  });
}

/** After a payment or a new order: every cached copy of the order and the order list. */
export function invalidateOrder(queryClient: QueryClient, orderId: string): Promise<void> {
  return queryClient.invalidateQueries({
    predicate: (query) =>
      (query.queryKey[0] === 'me' && query.queryKey[1] === 'orders') ||
      query.queryKey.includes(orderId),
  });
}
