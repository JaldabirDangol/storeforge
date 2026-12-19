import { createFileRoute } from '@tanstack/react-router';
import { CategoryList } from '../../../features/catalog/category-list';

export const Route = createFileRoute('/admin/_dashboard/categories')({
  head: () => ({ meta: [{ title: 'Categories · StoreForge' }] }),
  component: CategoryList,
});
