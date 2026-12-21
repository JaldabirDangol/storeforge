import { createFileRoute } from '@tanstack/react-router';
import { ReportsPage } from '../../../features/bulk/reports-page';

export const Route = createFileRoute('/admin/_dashboard/reports')({
  head: () => ({ meta: [{ title: 'Reports · StoreForge' }] }),
  component: () => <ReportsPage />,
});
