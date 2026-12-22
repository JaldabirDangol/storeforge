import { createFileRoute } from '@tanstack/react-router';
import { SupportPage } from '../../../features/store/support-page';

export const Route = createFileRoute('/(store)/_store/support/')({
  validateSearch: (search: Record<string, unknown>): { order?: number } => {
    const order = Number(search.order);
    return Number.isInteger(order) && order > 0 ? { order } : {};
  },
  head: () => ({ meta: [{ title: 'Help' }] }),
  component: () => <SupportPage orderNumber={Route.useSearch().order} />,
});
