import { createFileRoute } from '@tanstack/react-router';
import { QuestionsPage } from '../../../features/support/questions-page';

export const Route = createFileRoute('/admin/_dashboard/questions')({
  head: () => ({ meta: [{ title: 'Product questions · StoreForge' }] }),
  component: () => <QuestionsPage />,
});
