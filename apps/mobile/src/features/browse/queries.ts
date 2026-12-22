/**
 * Discovery data: home, category and collection pages, search, suggestions and recommendations.
 * Every hook is one TanStack query, so a screen that mounts twice asks once.
 */
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  api,
  unwrap,
  type StoreCategoryPage,
  type StoreHome,
  type StoreSearchPage,
  type StoreSearchSuggestions,
  type components,
} from '@/api';
import { queryKeys } from '@/state/query-keys';
import { useSession } from '@/state/session';
import { cleanFilters, listingQuery, type ListingState } from './listing';

export type StoreCollectionPage = components['schemas']['StoreCollectionPage'];
export type Recommendations = components['schemas']['Recommendations'];
export type RecommendationSection = components['schemas']['RecommendationSection'];
export type Placement = 'home' | 'product' | 'cart' | 'wishlist' | 'search';

/** Products per page of a listing (the API's default and the web's). */
export const PAGE_SIZE = 24;

/** The key of a listing state: the same filters in any order are the same query. */
function keyOf(state: ListingState) {
  return { sort: state.sort ?? null, ...cleanFilters(state.filters) };
}

export function useHome() {
  return useQuery<StoreHome>({
    queryKey: queryKeys.home,
    queryFn: ({ signal }) => unwrap(api.GET('/api/v1/store/home', { signal })),
    staleTime: 60_000,
  });
}

function nextCursor(last: { page: { hasMore: boolean; nextCursor: string | null } }) {
  return last.page.hasMore && last.page.nextCursor ? last.page.nextCursor : undefined;
}

export function useCategoryListing(slug: string, state: ListingState, enabled = true) {
  return useInfiniteQuery({
    queryKey: queryKeys.category(slug, keyOf(state)),
    queryFn: ({ pageParam, signal }) =>
      unwrap(
        api.GET('/api/v1/store/categories/{slug}', {
          params: {
            path: { slug },
            query: {
              ...listingQuery(state),
              // Best match is a search order; a category does not have it.
              sort: state.sort === 'relevance' ? undefined : state.sort,
              limit: PAGE_SIZE,
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
          signal,
        }),
      ) as Promise<StoreCategoryPage>,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextCursor,
    placeholderData: keepPreviousData,
    enabled: enabled && slug.length > 0,
  });
}

/** A category's first few products and its subcategories, for the Explore panel. */
export function useCategoryPreview(slug: string | undefined) {
  return useQuery<StoreCategoryPage>({
    queryKey: queryKeys.category(slug ?? '', { preview: true }),
    queryFn: ({ signal }) =>
      unwrap(
        api.GET('/api/v1/store/categories/{slug}', {
          params: { path: { slug: slug! }, query: { limit: 4 } },
          signal,
        }),
      ),
    enabled: Boolean(slug),
    staleTime: 60_000,
  });
}

export function useCollection(slug: string, enabled = true) {
  return useQuery<StoreCollectionPage>({
    queryKey: ['collection', slug],
    queryFn: ({ signal }) =>
      unwrap(api.GET('/api/v1/store/collections/{slug}', { params: { path: { slug } }, signal })),
    enabled: enabled && slug.length > 0,
  });
}

export function useSearchResults(q: string, state: ListingState) {
  return useInfiniteQuery({
    queryKey: queryKeys.search(q, keyOf(state)),
    queryFn: ({ pageParam, signal }) =>
      unwrap(
        api.GET('/api/v1/store/search', {
          params: {
            query: {
              q,
              ...listingQuery(state),
              limit: PAGE_SIZE,
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
          signal,
        }),
      ) as Promise<StoreSearchPage>,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextCursor,
    placeholderData: keepPreviousData,
    enabled: q.length > 0,
  });
}

/** Suggestions while typing; with no words, the store's popular searches. */
export function useSearchSuggestions(q: string, enabled = true) {
  return useQuery<StoreSearchSuggestions>({
    queryKey: ['search', 'suggest', q],
    queryFn: ({ signal }) =>
      unwrap(api.GET('/api/v1/store/search/suggest', { params: { query: { q } }, signal })),
    enabled,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

/**
 * The recommendation lists of one place (docs/architecture/recommendations.md). Signed in, they
 * may be personal, so the key carries the session state. A failure just leaves them out.
 */
export function useRecommendations(placement: Placement, product?: string, enabled = true) {
  const { isSignedIn } = useSession();
  return useQuery<Recommendations>({
    queryKey: ['recommendations', placement, product ?? null, isSignedIn],
    queryFn: ({ signal }) =>
      unwrap(
        api.GET('/api/v1/store/recommendations', {
          params: { query: { placement, ...(product ? { product } : {}) } },
          signal,
        }),
      ),
    enabled,
    staleTime: 5 * 60_000,
    retry: false,
  });
}
