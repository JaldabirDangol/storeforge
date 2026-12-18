import { createFileRoute } from '@tanstack/react-router';
import { AuthHeading } from '../../../features/auth/auth-layout';
import { ForgotPasswordForm } from '../../../features/auth/forgot-password-form';

export const Route = createFileRoute('/admin/_auth/forgot-password')({
  head: () => ({ meta: [{ title: 'Forgot password · StoreForge' }] }),
  component: () => (
    <>
      <AuthHeading title="Forgot your password?">
        Enter your email and we will send you a link to choose a new one.
      </AuthHeading>
      <ForgotPasswordForm />
    </>
  ),
});
