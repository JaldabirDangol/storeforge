import { createFileRoute } from '@tanstack/react-router';
import { PromotionList } from '../../../features/promotions/promotion-list';

export const Route = createFileRoute('/admin/_dashboard/offers')({
  head: () => ({ meta: [{ title: 'Offers · StoreForge' }] }),
  component: () => <PromotionList />,
});
