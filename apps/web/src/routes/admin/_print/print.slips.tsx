import { createFileRoute } from '@tanstack/react-router';
import { PrintSheets, orderIds } from '../../../features/orders/print-sheets';

export const Route = createFileRoute('/admin/_print/print/slips')({
  head: () => ({ meta: [{ title: 'Packing slips · StoreForge' }] }),
  validateSearch: (search: Record<string, unknown>) => ({ ids: orderIds(search.ids).join() }),
  component: Sheets,
});

function Sheets() {
  return <PrintSheets kind="slips" ids={orderIds(Route.useSearch().ids)} />;
}
