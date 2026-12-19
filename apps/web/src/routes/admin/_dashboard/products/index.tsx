import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useCallback } from 'react';
import {
  ProductList,
  type ProductFilters,
  type ProductSort,
} from '../../../../features/catalog/product-list';

const STATUSES = ['draft', 'published', 'archived'] as const;
const SORTS = ['createdAt', '-createdAt', 'updatedAt', '-updatedAt', 'title', '-title'] as const;

/** Filters live in the URL: `?q=bag&status=draft&sort=title`. Unknown values are dropped. */
function validateSearch(search: Record<string, unknown>): ProductFilters {
  const q = typeof search.q === 'string' ? search.q.trim().slice(0, 100) : '';
  const status = STATUSES.find((s) => s === search.status);
  const categoryId = typeof search.categoryId === 'string' ? search.categoryId : '';
  const sort = SORTS.find((s) => s === search.sort);
  return {
    ...(q ? { q } : {}),
    ...(status ? { status } : {}),
    ...(categoryId ? { categoryId } : {}),
    ...(sort ? { sort: sort as ProductSort } : {}),
  };
}

export const Route = createFileRoute('/admin/_dashboard/products/')({
  head: () => ({ meta: [{ title: 'Products · StoreForge' }] }),
  validateSearch,
  component: ProductsPage,
});

function ProductsPage() {
  const filters = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const onFiltersChange = useCallback(
    (next: ProductFilters) => {
      void navigate({
        search: () => validateSearch(next as Record<string, unknown>),
        replace: true,
      });
    },
    [navigate],
  );
  return <ProductList filters={filters} onFiltersChange={onFiltersChange} />;
}
