import { createFileRoute } from '@tanstack/react-router';
import { OrdersPage } from '../../../../features/account/orders-page';

export const Route = createFileRoute('/(store)/_store/account/')({
  head: () => ({
    meta: [{ title: 'Your orders' }, { name: 'robots', content: 'noindex' }],
  }),
  component: OrdersPage,
});
