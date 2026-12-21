import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useCallback } from 'react';
import { StockAlertForm } from '../../../features/bulk/low-stock';
import { StockList, type StockFilters } from '../../../features/stock/stock-list';

/** Filters live in the URL: `?q=bag&productId=…`. Unknown values are dropped. */
function validateSearch(search: Record<string, unknown>): StockFilters {
  const q = typeof search.q === 'string' ? search.q.trim().slice(0, 100) : '';
  const productId =
    typeof search.productId === 'string' && /^[0-9a-f-]{36}$/i.test(search.productId)
      ? search.productId
      : '';
  return { ...(q ? { q } : {}), ...(productId ? { productId } : {}) };
}

export const Route = createFileRoute('/admin/_dashboard/stock')({
  head: () => ({ meta: [{ title: 'Stock · StoreForge' }] }),
  validateSearch,
  component: StockPage,
});

function StockPage() {
  const filters = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const onFiltersChange = useCallback(
    (next: StockFilters) => {
      void navigate({
        search: () => validateSearch(next as Record<string, unknown>),
        replace: true,
      });
    },
    [navigate],
  );
  return (
    <>
      <StockList filters={filters} onFiltersChange={onFiltersChange} />
      <StockAlertForm />
    </>
  );
}
