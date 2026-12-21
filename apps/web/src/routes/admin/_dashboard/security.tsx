import { createFileRoute } from '@tanstack/react-router';
import { PageHeader } from '@storeforge/ui';
import { TwoFactorSection } from '../../../features/security/two-factor-section';

export const Route = createFileRoute('/admin/_dashboard/security')({
  head: () => ({ meta: [{ title: 'Sign-in security · StoreForge' }] }),
  component: SecurityPage,
});

function SecurityPage() {
  const { staff } = Route.useRouteContext();
  return (
    <>
      <PageHeader title="Sign-in security" description="Protect your own staff account." />
      <div className="max-w-xl">
        <TwoFactorSection enabled={staff.user.twoFactorEnabled === true} />
      </div>
    </>
  );
}
