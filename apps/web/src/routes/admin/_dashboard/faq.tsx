import { createFileRoute } from '@tanstack/react-router';
import { FaqEditor } from '../../../features/support/faq-editor';

export const Route = createFileRoute('/admin/_dashboard/faq')({
  head: () => ({ meta: [{ title: 'FAQ · StoreForge' }] }),
  component: () => <FaqEditor />,
});
