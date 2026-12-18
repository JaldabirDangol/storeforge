import { createFileRoute } from '@tanstack/react-router';
import { PageHeader } from '../../features/admin/admin-shell';
import { EmptyState } from '../../features/empty-state';

export const Route = createFileRoute('/admin/settings')({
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
