import { createFileRoute } from '@tanstack/react-router';
import { OrderDetail } from '../../../../features/orders/order-detail';

export const Route = createFileRoute('/admin/_dashboard/orders/$orderId')({
  head: () => ({ meta: [{ title: 'Order · StoreForge' }] }),
  component: OrderPage,
});

function OrderPage() {
  const { orderId } = Route.useParams();
  return <OrderDetail orderId={orderId} />;
}
