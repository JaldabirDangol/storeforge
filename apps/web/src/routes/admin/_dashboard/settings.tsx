import { createFileRoute } from '@tanstack/react-router';
import { SettingsPage } from '../../../features/settings/settings-page';

export const Route = createFileRoute('/admin/_dashboard/settings')({
  head: () => ({ meta: [{ title: 'Settings · StoreForge' }] }),
  component: SettingsPage,
});
