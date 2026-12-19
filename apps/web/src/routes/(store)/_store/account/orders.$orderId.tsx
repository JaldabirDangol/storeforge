import { createFileRoute } from '@tanstack/react-router';
import { OrderDetailPage } from '../../../../features/account/order-detail-page';

export const Route = createFileRoute('/(store)/_store/account/orders/$orderId')({
  head: () => ({
    meta: [{ title: 'Your order' }, { name: 'robots', content: 'noindex' }],
  }),
  component: Order,
});

function Order() {
  return <OrderDetailPage orderId={Route.useParams().orderId} />;
}
