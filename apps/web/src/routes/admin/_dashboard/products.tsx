import { createFileRoute } from '@tanstack/react-router';
import { EmptyState, PageHeader } from '@storeforge/ui';

export const Route = createFileRoute('/admin/_dashboard/products')({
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
