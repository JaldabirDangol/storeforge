import { createFileRoute } from '@tanstack/react-router';
import { PrintSheets, orderIds } from '../../../features/orders/print-sheets';

export const Route = createFileRoute('/admin/_print/print/labels')({
  head: () => ({ meta: [{ title: 'Shipping labels · StoreForge' }] }),
  validateSearch: (search: Record<string, unknown>) => ({ ids: orderIds(search.ids).join() }),
  component: Sheets,
});

function Sheets() {
  return <PrintSheets kind="labels" ids={orderIds(Route.useSearch().ids)} />;
}
