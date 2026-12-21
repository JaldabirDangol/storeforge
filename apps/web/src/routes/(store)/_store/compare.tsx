import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import { compareSlugs, readCompare, toggleCompare } from '../../../features/store/compare-client';
import { CompareView } from '../../../features/store/compare-page';
import { ListingSkeleton } from '../../../features/store/loading';
import { PageUnavailable } from '../../../features/store/store-errors';
import { getProduct } from '../../../server/store-pages';

export const Route = createFileRoute('/(store)/_store/compare')({
  validateSearch: (raw: Record<string, unknown>): { p?: string[] } => {
    const p = compareSlugs(raw.p);
    return p.length > 0 ? { p } : {};
  },
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const results = await Promise.all((deps.p ?? []).map((slug) => getProduct({ data: { slug } })));
    if (results.some((r) => r.status === 'unavailable')) throw new Error('compare unavailable');
    // A product no longer sold is simply left out.
    return results.flatMap((r) => (r.status === 'ok' ? [r.data] : []));
  },
  head: () => ({
    meta: [{ title: 'Compare products' }, { name: 'robots', content: 'noindex' }],
  }),
  errorComponent: PageUnavailable,
  pendingComponent: () => <ListingSkeleton label="Comparing" />,
  component: Compare,
});

function Compare() {
  const products = Route.useLoaderData();
  const { p } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  // Reached without a list in the address: use the one kept in this browser.
  useEffect(() => {
    const kept = readCompare();
    if (!p && kept.length > 0) void navigate({ search: { p: [...kept] }, replace: true });
  }, [p, navigate]);
  return (
    <CompareView
      products={products}
      onRemove={(slug) => {
        if (readCompare().includes(slug)) toggleCompare(slug);
        const rest = (p ?? []).filter((s) => s !== slug);
        void navigate({ search: rest.length > 0 ? { p: rest } : {}, replace: true });
      }}
    />
  );
}
