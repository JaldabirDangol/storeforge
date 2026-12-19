import { Outlet, createFileRoute, redirect } from '@tanstack/react-router';
import { DashboardError } from '../../features/admin/dashboard-error';
import { loadStaffSession } from '../../features/auth/session';

/**
 * Signed-in pages meant for paper, such as the invoice: the same session check as the dashboard,
 * without its sidebar and top bar.
 */
export const Route = createFileRoute('/admin/_print')({
  beforeLoad: async ({ location }) => {
    const result = await loadStaffSession();
    if (!result.ok) throw new Error(`session check failed: ${result.code}`);
    if (!result.data) {
      throw redirect({ to: '/admin/sign-in', search: { redirect: location.href } });
    }
    return { staff: result.data };
  },
  errorComponent: DashboardError,
  component: Outlet,
});
