import { createFileRoute } from '@tanstack/react-router';
import { PaymentsPage } from '../../../features/payments/payments-page';

export const Route = createFileRoute('/admin/_dashboard/payments')({
  head: () => ({ meta: [{ title: 'Payments · StoreForge' }] }),
  component: () => <PaymentsPage />,
});
