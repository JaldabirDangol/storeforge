import { createFileRoute } from '@tanstack/react-router';
import { PageHeader } from '../../features/admin/admin-shell';
import { EmptyState } from '../../features/empty-state';

export const Route = createFileRoute('/admin/products')({
  head: () => ({ meta: [{ title: 'Products · StoreForge' }] }),
  component: ProductsPage,
});

function ProductsPage() {
  return (
    <>
      <PageHeader title="Products" description="What you sell, with variants, prices and stock." />
      <EmptyState title="No products yet">
        Adding and importing products arrives with the catalog module. Your products will be listed
        here.
      </EmptyState>
    </>
  );
}
