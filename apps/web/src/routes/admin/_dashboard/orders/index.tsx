import { createFileRoute } from '@tanstack/react-router';
import { OrderList } from '../../../../features/orders/order-list';

export const Route = createFileRoute('/admin/_dashboard/orders/')({
  head: () => ({ meta: [{ title: 'Orders · StoreForge' }] }),
  component: () => <OrderList />,
});
