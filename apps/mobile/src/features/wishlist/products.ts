/**
 * The products on the wishlist, as the API sells them now: the wishlist holds slugs only, so each
 * one is read with `GET /store/products/{slug}` (404: no longer sold). The fields the screen
 * shows are also kept on the phone, so the list can still be shown, read only, offline.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQueries, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api, isApiError, unwrap, type StoreProduct } from '@/api';
import { env } from '@/config/env';
import { queryKeys } from '@/state';
import type { ProductCardData } from '@/ui';

/** What the wishlist shows of a product: fields copied from the API's answer, nothing derived. */
export type WishlistItem = Pick<
  StoreProduct,
  'slug' | 'title' | 'brand' | 'options' | 'variants'
> & {
  image: StoreProduct['images'][number] | null;
  rating: StoreProduct['reviews']['summary'];
};

export function toItem(product: StoreProduct): WishlistItem {
  return {
    slug: product.slug,
    title: product.title,
    brand: product.brand,
    options: product.options,
    variants: product.variants,
    image: product.images[0] ?? null,
    rating: product.reviews?.summary ?? null,
  };
}

const KEY = `storeforge.wishlist-products.${env.storeId || 'x'}`;
const itemKey = (slug: string) => ['wishlist-product', slug] as const;
const snapshotKey = ['wishlist-product-snapshot'] as const;

interface Snapshot {
  savedAt: number;
  items: Record<string, WishlistItem | null>;
}

async function readSnapshot(): Promise<Snapshot> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const value = raw ? (JSON.parse(raw) as Partial<Snapshot>) : null;
    if (
      value &&
      typeof value.savedAt === 'number' &&
      value.items &&
      typeof value.items === 'object'
    ) {
      return { savedAt: value.savedAt, items: value.items };
    }
  } catch {
    // Unreadable: nothing saved.
  }
  return { savedAt: 0, items: {} };
}

async function writeSnapshot(items: Record<string, WishlistItem | null>): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify({ savedAt: Date.now(), items }));
  } catch {
    // Storage full: the live list still works.
  }
}

export async function clearWishlistSnapshot(): Promise<void> {
  try {
    await AsyncStorage.removeItem(KEY);
  } catch {
    // Nothing to do.
  }
}

/** A product page already read (the product screen's cache), to show at once. */
function cachedProduct(queryClient: QueryClient, slug: string): WishlistItem | undefined {
  const data = queryClient.getQueryData<unknown>(queryKeys.product(slug));
  if (data && typeof data === 'object' && 'variants' in data && 'slug' in data) {
    return toItem(data as StoreProduct);
  }
  return undefined;
}

export async function fetchItem(slug: string): Promise<WishlistItem | null> {
  try {
    return toItem(
      await unwrap(api.GET('/api/v1/store/products/{slug}', { params: { path: { slug } } })),
    );
  } catch (error) {
    if (isApiError(error) && error.isNotFound) return null;
    throw error;
  }
}

export interface WishlistEntry {
  slug: string;
  /** null: the store no longer sells it. undefined: not loaded yet. */
  item: WishlistItem | null | undefined;
  /** Shown from the copy kept on the phone, not a fresh answer. */
  stale: boolean;
  error: unknown;
  refetch: () => void;
}

export function useWishlistProducts(slugs: readonly string[]) {
  const queryClient = useQueryClient();
  const snapshot = useQuery({ queryKey: snapshotKey, queryFn: readSnapshot, staleTime: Infinity });
  const results = useQueries({
    queries: slugs.map((slug) => ({
      queryKey: itemKey(slug),
      queryFn: () => fetchItem(slug),
      staleTime: 60_000,
      placeholderData: () => cachedProduct(queryClient, slug) ?? snapshot.data?.items[slug],
    })),
  });

  const entries: WishlistEntry[] = slugs.map((slug, i) => {
    const r = results[i]!;
    return {
      slug,
      item: r.data,
      stale: r.isPlaceholderData,
      error: r.isError && r.data === undefined ? r.error : null,
      refetch: () => void r.refetch(),
    };
  });

  const allFresh = results.length > 0 && results.every((r) => r.isSuccess && !r.isPlaceholderData);
  const signature = allFresh ? slugs.join('|') + results.map((r) => r.dataUpdatedAt).join('|') : '';
  useEffect(() => {
    if (!signature) return;
    const items: Record<string, WishlistItem | null> = {};
    slugs.forEach((slug, i) => {
      const data = results[i]?.data;
      if (data !== undefined) items[slug] = data;
    });
    void writeSnapshot(items);
    // `signature` changes exactly when a fresh answer arrives.
  }, [signature]);

  return {
    entries,
    savedAt: snapshot.data?.savedAt ?? 0,
    refetchAll: () => results.forEach((r) => void r.refetch()),
  };
}

/**
 * The card's figures from the product's variants as the API sent them: the lowest variant price
 * (shown "From" when they differ, as the web storefront does) with that variant's compare-at
 * price, and in stock when any variant is.
 */
export function cardData(item: WishlistItem): ProductCardData | null {
  const first = item.variants[0];
  if (!first) return null;
  const lowest = item.variants.reduce((a, v) => (v.price.amount < a.price.amount ? v : a), first);
  return {
    slug: item.slug,
    title: item.title,
    brand: item.brand,
    image: item.image,
    priceFrom: lowest.price,
    priceVaries: item.variants.some((v) => v.price.amount !== lowest.price.amount),
    compareAtPrice: lowest.compareAtPrice,
    inStock: item.variants.some((v) => v.inStock),
    rating: item.rating,
  };
}
