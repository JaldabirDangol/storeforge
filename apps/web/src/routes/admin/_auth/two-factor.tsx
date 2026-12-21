import { createFileRoute, redirect } from '@tanstack/react-router';
import { AuthHeading } from '../../../features/auth/auth-layout';
import { loadStaffSession } from '../../../features/auth/session';
import { TwoFactorChallenge } from '../../../features/auth/two-factor-challenge';
import { safeAdminRedirect } from '../../../server/auth-response';

export const Route = createFileRoute('/admin/_auth/two-factor')({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } =>
    typeof search.redirect === 'string' ? { redirect: safeAdminRedirect(search.redirect) } : {},
  beforeLoad: async ({ search }) => {
    const result = await loadStaffSession();
    if (result.ok && result.data) throw redirect({ href: search.redirect ?? '/admin' });
  },
  head: () => ({ meta: [{ title: 'Two-factor sign-in · StoreForge' }] }),
  component: TwoFactorPage,
});

function TwoFactorPage() {
  const { redirect: target } = Route.useSearch();
  return (
    <>
      <AuthHeading title="Enter your code">
        Your account asks for a second step after the password.
      </AuthHeading>
      <TwoFactorChallenge redirectTo={target ?? '/admin'} />
    </>
  );
}
