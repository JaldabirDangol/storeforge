import { Outlet, createFileRoute } from '@tanstack/react-router';
import { AuthLayout } from '../../features/auth/auth-layout';

/** Sign-in, password reset and invitation pages: no dashboard chrome. */
export const Route = createFileRoute('/admin/_auth')({
  component: () => (
    <AuthLayout>
      <Outlet />
    </AuthLayout>
  ),
});
