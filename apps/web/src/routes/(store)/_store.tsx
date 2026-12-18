import { Outlet, createFileRoute } from '@tanstack/react-router';
import { StoreShell } from '../../features/store/store-shell';

/** Pathless layout for every storefront page (server-rendered for SEO). */
export const Route = createFileRoute('/(store)/_store')({
  component: StoreLayout,
});

// Placeholder until store settings are read from the API by host.
const store = { name: 'Your store' };

function StoreLayout() {
  return (
    <StoreShell store={store}>
      <Outlet />
    </StoreShell>
  );
}
