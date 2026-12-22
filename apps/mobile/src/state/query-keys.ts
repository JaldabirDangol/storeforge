/**
 * Query keys shared by screens. Keys of data that belongs to the signed-in shopper start with
 * 'me' so `queryClient.removeQueries({ queryKey: ['me'] })` drops all of it at sign-out.
 */
export const queryKeys = {
  storefront: ['storefront'] as const,
  home: ['home'] as const,
  cart: ['cart'] as const,
  product: (slug: string) => ['product', slug] as const,
  category: (slug: string, filters?: unknown) => ['category', slug, filters ?? null] as const,
  search: (q: string, filters?: unknown) => ['search', q, filters ?? null] as const,
  me: ['me'] as const,
  wishlist: ['me', 'wishlist'] as const,
  guestWishlist: ['guest-wishlist'] as const,
  orders: ['me', 'orders'] as const,
  order: (id: string) => ['me', 'orders', id] as const,
  addresses: ['me', 'addresses'] as const,
  sessions: ['me', 'sessions'] as const,
  returns: ['me', 'returns'] as const,
};
