import { createFileRoute } from '@tanstack/react-router';
import { AuthHeading } from '../../../features/auth/auth-layout';
import { ResetPasswordForm } from '../../../features/auth/reset-password-form';

/** Landing page of the emailed reset link: ?token=… or ?error=INVALID_TOKEN. */
export const Route = createFileRoute('/admin/_auth/reset-password')({
  validateSearch: (search: Record<string, unknown>): { token?: string; error?: string } => ({
    ...(typeof search.token === 'string' && search.token.length <= 500
      ? { token: search.token }
      : {}),
    ...(typeof search.error === 'string' ? { error: search.error.slice(0, 64) } : {}),
  }),
  head: () => ({ meta: [{ title: 'Choose a new password · StoreForge' }] }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const { token, error } = Route.useSearch();
  return (
    <>
      <AuthHeading title="Choose a new password" />
      <ResetPasswordForm token={error ? null : (token ?? null)} />
    </>
  );
}
