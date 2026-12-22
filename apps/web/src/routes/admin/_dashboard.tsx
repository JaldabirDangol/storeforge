import { Outlet, createFileRoute, redirect } from '@tanstack/react-router';
import { AdminShell } from '../../features/admin/admin-shell';
import { DashboardError } from '../../features/admin/dashboard-error';
import { RequiredTwoFactorGate } from '../../features/security/required-two-factor-gate';
import { loadStaffSession } from '../../features/auth/session';

/**
 * Signed-in dashboard layout. Each child page is code-split. Without a
 * session the user is sent to sign in and brought back afterwards.
 */
export const Route = createFileRoute('/admin/_dashboard')({
  beforeLoad: async ({ location }) => {
    const result = await loadStaffSession();
    if (!result.ok) throw new Error(`session check failed: ${result.code}`);
    if (!result.data) {
      throw redirect({ to: '/admin/sign-in', search: { redirect: location.href } });
    }
    return { staff: result.data };
  },
  errorComponent: DashboardError,
  component: DashboardLayout,
});

function DashboardLayout() {
  const { staff, preferences } = Route.useRouteContext();
  return (
    <AdminShell staff={staff} preferences={preferences}>
      <RequiredTwoFactorGate enabled={staff.user.twoFactorEnabled === true} />
      <Outlet />
    </AdminShell>
  );
}
