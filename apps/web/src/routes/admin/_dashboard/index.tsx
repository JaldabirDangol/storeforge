import { createFileRoute } from '@tanstack/react-router';
import { PageHeader } from '@storeforge/ui';
import { LowStock } from '../../../features/bulk/low-stock';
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
      <LowStock />
    </>
  );
}
