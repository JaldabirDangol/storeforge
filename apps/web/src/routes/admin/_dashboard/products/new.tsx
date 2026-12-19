import { createFileRoute } from '@tanstack/react-router';
import { ProductCreate } from '../../../../features/catalog/product-create';

export const Route = createFileRoute('/admin/_dashboard/products/new')({
  head: () => ({ meta: [{ title: 'New product · StoreForge' }] }),
  component: ProductCreate,
});
