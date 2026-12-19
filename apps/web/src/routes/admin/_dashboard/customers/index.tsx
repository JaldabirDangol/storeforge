import { createFileRoute } from '@tanstack/react-router';
import { CustomerList } from '../../../../features/customers/customer-list';

export const Route = createFileRoute('/admin/_dashboard/customers/')({
  head: () => ({ meta: [{ title: 'Customers · StoreForge' }] }),
  component: () => <CustomerList />,
});
