import { createFileRoute } from '@tanstack/react-router';
import { CartPage } from '../../../features/store/cart-page';

export const Route = createFileRoute('/(store)/_store/cart')({
  head: () => ({
    meta: [{ title: 'Your bag' }, { name: 'robots', content: 'noindex' }],
  }),
  component: CartPage,
});
