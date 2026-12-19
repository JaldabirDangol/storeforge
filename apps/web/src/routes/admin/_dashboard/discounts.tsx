import { createFileRoute } from '@tanstack/react-router';
import { DiscountList } from '../../../features/discounts/discount-list';

export const Route = createFileRoute('/admin/_dashboard/discounts')({
  head: () => ({ meta: [{ title: 'Discounts · StoreForge' }] }),
  component: () => <DiscountList />,
});
