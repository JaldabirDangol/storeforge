import { createFileRoute } from '@tanstack/react-router';
import { ReturnDetail } from '../../../../features/returns/return-detail';

export const Route = createFileRoute('/admin/_dashboard/returns/$returnId')({
  head: () => ({ meta: [{ title: 'Return · StoreForge' }] }),
  component: ReturnPage,
});

function ReturnPage() {
  return <ReturnDetail returnId={Route.useParams().returnId} />;
}
