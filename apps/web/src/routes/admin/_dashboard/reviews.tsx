import { createFileRoute } from '@tanstack/react-router';
import { ReviewList } from '../../../features/reviews/review-list';

export const Route = createFileRoute('/admin/_dashboard/reviews')({
  head: () => ({ meta: [{ title: 'Reviews · StoreForge' }] }),
  component: () => <ReviewList />,
});
