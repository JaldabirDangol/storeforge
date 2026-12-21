import { createFileRoute } from '@tanstack/react-router';
import { PagesEditor } from '../../../features/content/pages-editor';

export const Route = createFileRoute('/admin/_dashboard/pages')({
  head: () => ({ meta: [{ title: 'Pages · StoreForge' }] }),
  component: PagesEditor,
});
