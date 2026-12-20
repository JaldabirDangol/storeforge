import { createFileRoute } from '@tanstack/react-router';
import { HomepagePage } from '../../../features/settings/homepage-page';

export const Route = createFileRoute('/admin/_dashboard/homepage')({
  head: () => ({ meta: [{ title: 'Home page · StoreForge' }] }),
  component: HomepagePage,
});
