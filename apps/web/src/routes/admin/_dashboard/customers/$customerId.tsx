import { createFileRoute } from '@tanstack/react-router';
import { CustomerDetail } from '../../../../features/customers/customer-detail';

export const Route = createFileRoute('/admin/_dashboard/customers/$customerId')({
  head: () => ({ meta: [{ title: 'Customer · StoreForge' }] }),
  component: CustomerPage,
});

function CustomerPage() {
  const { customerId } = Route.useParams();
  return <CustomerDetail customerId={customerId} />;
}
