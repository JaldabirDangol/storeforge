import { createFileRoute } from '@tanstack/react-router';
import { LoyaltySettingsForm } from '../../../features/loyalty/settings-form';

export const Route = createFileRoute('/admin/_dashboard/loyalty')({
  head: () => ({ meta: [{ title: 'Loyalty · StoreForge' }] }),
  component: LoyaltySettingsForm,
});
