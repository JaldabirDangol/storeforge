import { Outlet, createFileRoute } from '@tanstack/react-router';
import { AdminShell } from '../../features/admin/admin-shell';

/** Dashboard layout. Each child page is code-split and loaded on demand. */
export const Route = createFileRoute('/admin')({
  head: () => ({
    meta: [{ title: 'Dashboard · StoreForge' }, { name: 'robots', content: 'noindex' }],
  }),
  component: AdminLayout,
});

function AdminLayout() {
  return (
    <AdminShell>
      <Outlet />
    </AdminShell>
  );
}
