import { createFileRoute } from '@tanstack/react-router';
import { PageHeader } from '../../features/admin/admin-shell';
import { EmptyState } from '../../features/empty-state';

export const Route = createFileRoute('/admin/customers')({
  head: () => ({ meta: [{ title: 'Customers · StoreForge' }] }),
  component: CustomersPage,
});

function CustomersPage() {
  return (
    <>
      <PageHeader title="Customers" description="People who have ordered from your store." />
      <EmptyState title="No customers yet">
        Customers are added when they place their first order. Their orders and contact details will
        be here.
      </EmptyState>
    </>
  );
}
