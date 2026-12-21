import { createFileRoute } from '@tanstack/react-router';
import { SearchAdmin } from '../../../features/search/search-admin';

export const Route = createFileRoute('/admin/_dashboard/search')({
  head: () => ({ meta: [{ title: 'Search · StoreForge' }] }),
  component: SearchAdmin,
});
