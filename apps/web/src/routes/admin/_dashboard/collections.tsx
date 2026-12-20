import { createFileRoute } from '@tanstack/react-router';
import { CollectionList } from '../../../features/catalog/collection-list';

export const Route = createFileRoute('/admin/_dashboard/collections')({
  head: () => ({ meta: [{ title: 'Collections · StoreForge' }] }),
  component: CollectionList,
});
