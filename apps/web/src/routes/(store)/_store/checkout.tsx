import { createFileRoute } from '@tanstack/react-router';
import { CheckoutPage } from '../../../features/store/checkout-page';

export const Route = createFileRoute('/(store)/_store/checkout')({
  head: () => ({
    meta: [{ title: 'Checkout' }, { name: 'robots', content: 'noindex' }],
  }),
  component: CheckoutPage,
});
