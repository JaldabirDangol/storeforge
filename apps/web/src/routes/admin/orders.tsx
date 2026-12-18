import { createFileRoute } from '@tanstack/react-router';
import { PageHeader } from '../../features/admin/admin-shell';
import { EmptyState } from '../../features/empty-state';

export const Route = createFileRoute('/admin/orders')({
  head: () => ({ meta: [{ title: 'Orders · StoreForge' }] }),
  component: OrdersPage,
});

function OrdersPage() {
  return (
    <>
      <PageHeader title="Orders" description="Every order placed in your store, newest first." />
      <EmptyState title="No orders yet">
        Orders from your storefront will show up here. Once products are added, share your store
        link to get the first one.
      </EmptyState>
    </>
  );
}
