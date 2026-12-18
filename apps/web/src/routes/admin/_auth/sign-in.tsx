import { createFileRoute, redirect } from '@tanstack/react-router';
import { AuthHeading } from '../../../features/auth/auth-layout';
import { loadStaffSession } from '../../../features/auth/session';
import { SignInForm } from '../../../features/auth/sign-in-form';
import { safeAdminRedirect } from '../../../server/auth-response';

export const Route = createFileRoute('/admin/_auth/sign-in')({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } =>
    typeof search.redirect === 'string' ? { redirect: safeAdminRedirect(search.redirect) } : {},
  beforeLoad: async ({ search }) => {
    // Already signed in: go straight on. If the API is down, show the form anyway.
    const result = await loadStaffSession();
    if (result.ok && result.data) throw redirect({ href: search.redirect ?? '/admin' });
  },
  head: () => ({ meta: [{ title: 'Sign in · StoreForge' }] }),
  component: SignInPage,
});

function SignInPage() {
  const { redirect: target } = Route.useSearch();
  return (
    <>
      <AuthHeading title="Sign in to your store" />
      <SignInForm redirectTo={target ?? '/admin'} />
    </>
  );
}
