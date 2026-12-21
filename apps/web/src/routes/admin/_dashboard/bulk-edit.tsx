import { createFileRoute } from '@tanstack/react-router';
import { BulkEditPage } from '../../../features/bulk/bulk-edit-page';

export const Route = createFileRoute('/admin/_dashboard/bulk-edit')({
  head: () => ({ meta: [{ title: 'Bulk edit · StoreForge' }] }),
  component: () => <BulkEditPage />,
});
