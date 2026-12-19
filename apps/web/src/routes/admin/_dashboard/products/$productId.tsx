import { createFileRoute } from '@tanstack/react-router';
import { ProductEdit } from '../../../../features/catalog/product-edit';

export const Route = createFileRoute('/admin/_dashboard/products/$productId')({
  head: () => ({ meta: [{ title: 'Product · StoreForge' }] }),
  component: ProductPage,
});

function ProductPage() {
  const { productId } = Route.useParams();
  return <ProductEdit productId={productId} />;
}
