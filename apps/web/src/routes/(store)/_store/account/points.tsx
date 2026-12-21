import { createFileRoute } from '@tanstack/react-router';
import { PointsPage } from '../../../../features/loyalty/points-page';

export const Route = createFileRoute('/(store)/_store/account/points')({
  head: () => ({
    meta: [{ title: 'Your points' }, { name: 'robots', content: 'noindex' }],
  }),
  component: PointsPage,
});
