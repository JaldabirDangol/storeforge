import { createFileRoute } from '@tanstack/react-router';
import { ImportPage } from '../../../features/bulk/import-page';

export const Route = createFileRoute('/admin/_dashboard/import')({
  head: () => ({ meta: [{ title: 'Import and export · StoreForge' }] }),
  component: () => <ImportPage />,
});
