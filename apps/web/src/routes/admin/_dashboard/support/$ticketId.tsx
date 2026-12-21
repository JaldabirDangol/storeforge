import { createFileRoute } from '@tanstack/react-router';
import { TicketDetail } from '../../../../features/support/ticket-detail';

export const Route = createFileRoute('/admin/_dashboard/support/$ticketId')({
  head: () => ({ meta: [{ title: 'Ticket · StoreForge' }] }),
  component: () => <TicketDetail ticketId={Route.useParams().ticketId} />,
});
