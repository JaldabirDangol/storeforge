import { createFileRoute } from '@tanstack/react-router';
import { EmptyState, PageHeader } from '@storeforge/ui';
import { KpiTiles } from '../../../features/overview/kpi-tiles';

export const Route = createFileRoute('/admin/_dashboard/')({
  head: () => ({ meta: [{ title: 'Overview · StoreForge' }] }),
  component: OverviewPage,
});

function OverviewPage() {
  return (
    <>
      <PageHeader title="Overview" description="Sales, orders and the work that needs you today." />
      <KpiTiles />
      <EmptyState title="Nothing needs attention yet">
        Orders to pack, bank transfers to confirm and low stock will be listed here, with counts and
        a link to each.
      </EmptyState>
    </>
  );
}
