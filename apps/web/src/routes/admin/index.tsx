import { createFileRoute } from '@tanstack/react-router';
import { PageHeader } from '../../features/admin/admin-shell';
import { EmptyState } from '../../features/empty-state';

export const Route = createFileRoute('/admin/')({
  head: () => ({ meta: [{ title: 'Overview · StoreForge' }] }),
  component: OverviewPage,
});

function OverviewPage() {
  return (
    <>
      <PageHeader title="Overview" description="Sales, orders and the work that needs you today." />
      <EmptyState title="Nothing needs attention yet">
        Orders to pack, bank transfers to confirm and low stock will be listed here, with counts and
        a link to each.
      </EmptyState>
    </>
  );
}
