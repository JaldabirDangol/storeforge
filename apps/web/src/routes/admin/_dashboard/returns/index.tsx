import { createFileRoute } from '@tanstack/react-router';
import { ReturnList } from '../../../../features/returns/return-list';

export const Route = createFileRoute('/admin/_dashboard/returns/')({
  head: () => ({ meta: [{ title: 'Returns · StoreForge' }] }),
  component: () => <ReturnList />,
});
