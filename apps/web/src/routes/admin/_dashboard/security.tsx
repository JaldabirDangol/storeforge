import { createFileRoute } from '@tanstack/react-router';
import { Banner, PageHeader } from '@storeforge/ui';
import { RequireTwoFactorSetting } from '../../../features/security/require-two-factor-setting';
import { TwoFactorSection } from '../../../features/security/two-factor-section';

export const Route = createFileRoute('/admin/_dashboard/security')({
  head: () => ({ meta: [{ title: 'Sign-in security · StoreForge' }] }),
  validateSearch: (search: Record<string, unknown>): { required?: boolean } =>
    search.required === true ? { required: true } : {},
  component: SecurityPage,
});

function SecurityPage() {
  const { staff } = Route.useRouteContext();
  const { required } = Route.useSearch();
  const enabled = staff.user.twoFactorEnabled === true;
  return (
    <>
      <PageHeader title="Sign-in security" description="Protect your own staff account." />
      <div className="flex max-w-xl flex-col gap-8">
        {required && !enabled ? (
          <Banner tone="warning" title="This business requires two-factor sign-in">
            Set it up below to carry on. Nothing else in the dashboard opens until it is on.
          </Banner>
        ) : null}
        <TwoFactorSection enabled={enabled} />
        {enabled ? <RequireTwoFactorSetting /> : null}
      </div>
    </>
  );
}
