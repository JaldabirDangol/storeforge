import { createFileRoute } from '@tanstack/react-router';
import { RecommendationPerformance } from '../../../features/recommendations/performance';

export const Route = createFileRoute('/admin/_dashboard/recommendations')({
  head: () => ({ meta: [{ title: 'Recommendations · StoreForge' }] }),
  component: () => <RecommendationPerformance />,
});
