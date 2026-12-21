import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { unwrap } from '../api/errors';
import type { Storefront } from '../api/types';
import { queryKeys } from '../state/query-keys';

/**
 * `GET /store/storefront`: the store's name, logo, brand theme (computed accent tokens), promo
 * line, category links, footer pages, contact details and returns link. It changes rarely, so it
 * is fresh for 10 minutes.
 */
export function useStorefront() {
  return useQuery<Storefront>({
    queryKey: queryKeys.storefront,
    queryFn: () => unwrap(api.GET('/api/v1/store/storefront')),
    staleTime: 10 * 60_000,
    gcTime: 24 * 60 * 60_000,
  });
}
