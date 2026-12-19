import { createFileRoute } from '@tanstack/react-router';
import { InvoicePage } from '../../../features/orders/invoice';

export const Route = createFileRoute('/admin/_print/orders/$orderId/invoice')({
  head: () => ({ meta: [{ title: 'Invoice · StoreForge' }] }),
  component: Invoice,
});

function Invoice() {
  return <InvoicePage orderId={Route.useParams().orderId} />;
}
