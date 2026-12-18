import { createFileRoute } from '@tanstack/react-router';
import { EmptyState, PageHeader } from '@storeforge/ui';

export const Route = createFileRoute('/admin/_dashboard/settings')({
  head: () => ({ meta: [{ title: 'Settings · StoreForge' }] }),
  component: SettingsPage,
});

function SettingsPage() {
  return (
    <>
      <PageHeader
        title="Settings"
        description="Business details, branding, payments and delivery."
      />
      <EmptyState title="Settings are not available yet">
        Business details, branding, payment methods and delivery charges will be set here.
      </EmptyState>
    </>
  );
}
