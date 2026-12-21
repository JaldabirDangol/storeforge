import { createFileRoute } from '@tanstack/react-router';
import { InboxPage } from '../../../../features/support/inbox-page';

export const Route = createFileRoute('/admin/_dashboard/support/')({
  head: () => ({ meta: [{ title: 'Support · StoreForge' }] }),
  component: () => <InboxPage />,
});
