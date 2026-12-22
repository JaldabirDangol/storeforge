/**
 * The cart. Every cart endpoint answers with the whole `Cart` (lines, itemCount, subtotal,
 * readyForCheckout), and that answer replaces the cached one: the app never adds up prices or
 * counts itself. The cart token travels in `X-Cart-Token` (see src/api/middleware.ts).
 *
 * Changes run one after another (mutation scope `cart`), so a fast run of taps on a quantity
 * stepper reaches the server in order and the last answer is the cart as it is.
 */
import {
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { api } from '../api/client';
import { unwrap } from '../api/errors';
import type { Cart } from '../api/types';
import { useIsOffline } from '../state/network';
import { writeCache } from '../state/offline-cache';
import { queryKeys } from '../state/query-keys';

const SCOPE = { id: 'cart' };
const UPDATE_KEY = ['cart', 'update'] as const;

function adopt(queryClient: QueryClient, cart: Cart): Cart {
  queryClient.setQueryData(queryKeys.cart, cart);
  void writeCache('cart', cart);
  return cart;
}

/** After a refused change (409 stock, 404 line gone) the server's cart is fetched again. */
function refetchOnError(queryClient: QueryClient) {
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.cart });
}

export async function fetchCart(): Promise<Cart> {
  return unwrap(api.GET('/api/v1/store/cart'));
}

/**
 * The cart as the API last sent it. Offline, the last good answer (saved on the device) is shown
 * and `isOffline` is true: show it read only.
 */
export function useCart() {
  const queryClient = useQueryClient();
  const isOffline = useIsOffline();
  const query = useQuery<Cart>({
    queryKey: queryKeys.cart,
    queryFn: async () => adopt(queryClient, await fetchCart()),
    staleTime: 15_000,
  });
  return {
    ...query,
    cart: query.data ?? null,
    /** From the API's `itemCount`; 0 before the first answer. */
    itemCount: query.data?.itemCount ?? 0,
    isOffline,
  };
}

export function useAddToCart() {
  const queryClient = useQueryClient();
  return useMutation({
    scope: SCOPE,
    mutationFn: ({ variantId, quantity = 1 }: { variantId: string; quantity?: number }) =>
      unwrap(api.POST('/api/v1/store/cart/items', { body: { variantId, quantity } })),
    onSuccess: (cart) => adopt(queryClient, cart),
    onError: refetchOnError(queryClient),
  });
}

export function useUpdateCartItem() {
  const queryClient = useQueryClient();
  return useMutation({
    scope: SCOPE,
    mutationKey: UPDATE_KEY,
    mutationFn: ({ itemId, quantity }: { itemId: string; quantity: number }) =>
      unwrap(
        api.PATCH('/api/v1/store/cart/items/{itemId}', {
          params: { path: { itemId } },
          body: { quantity },
        }),
      ),
    onSuccess: (cart) => adopt(queryClient, cart),
    onError: refetchOnError(queryClient),
  });
}

export function useRemoveCartItem() {
  const queryClient = useQueryClient();
  return useMutation({
    scope: SCOPE,
    mutationFn: ({ itemId }: { itemId: string }) =>
      unwrap(api.DELETE('/api/v1/store/cart/items/{itemId}', { params: { path: { itemId } } })),
    onSuccess: (cart) => adopt(queryClient, cart),
    onError: refetchOnError(queryClient),
  });
}

/**
 * Quantities the shopper has asked for that the server has not answered yet, by line id, for an
 * optimistic stepper: show `pending[line.id] ?? line.quantity`. Prices and totals stay the API's
 * until its answer arrives.
 */
export function usePendingCartQuantities(): Record<string, number> {
  const pending = useMutationState({
    filters: { mutationKey: UPDATE_KEY, status: 'pending' },
    select: (mutation) => mutation.state.variables as { itemId: string; quantity: number },
  });
  const out: Record<string, number> = {};
  for (const v of pending) if (v) out[v.itemId] = v.quantity;
  return out;
}
