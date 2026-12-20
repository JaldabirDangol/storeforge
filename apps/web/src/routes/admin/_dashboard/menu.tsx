import { createFileRoute } from '@tanstack/react-router';
import { MenuPage } from '../../../features/settings/menu-page';

export const Route = createFileRoute('/admin/_dashboard/menu')({
  head: () => ({ meta: [{ title: 'Menu · StoreForge' }] }),
  component: MenuPage,
});
