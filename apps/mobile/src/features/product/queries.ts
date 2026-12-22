import { useQuery } from '@tanstack/react-query';
import { api, unwrap, type StoreProduct } from '@/api';
import { queryKeys } from '@/state/query-keys';

/** GET /store/products/{slug}: pictures, options, variants with their prices and stock. */
export function useProduct(slug: string) {
  return useQuery<StoreProduct>({
    queryKey: queryKeys.product(slug),
    queryFn: ({ signal }) =>
      unwrap(api.GET('/api/v1/store/products/{slug}', { params: { path: { slug } }, signal })),
    enabled: slug.length > 0,
  });
}
