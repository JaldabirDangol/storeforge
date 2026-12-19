import { createFileRoute } from '@tanstack/react-router';
import { OrderPage } from '../../../features/store/order-page';

export const Route = createFileRoute('/(store)/_store/orders/$orderId')({
  head: () => ({
    meta: [{ title: 'Your order' }, { name: 'robots', content: 'noindex' }],
  }),
  component: Order,
});

function Order() {
  return <OrderPage orderId={Route.useParams().orderId} />;
}
