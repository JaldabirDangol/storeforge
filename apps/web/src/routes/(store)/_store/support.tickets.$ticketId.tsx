import { createFileRoute } from '@tanstack/react-router';
import { TicketPage } from '../../../features/store/ticket-page';

export const Route = createFileRoute('/(store)/_store/support/tickets/$ticketId')({
  head: () => ({
    meta: [{ title: 'Your message' }, { name: 'robots', content: 'noindex' }],
  }),
  component: () => <TicketPage ticketId={Route.useParams().ticketId} />,
});
