import { createFileRoute, getRouteApi } from '@tanstack/react-router';
import { StoreHome } from '../../../features/store/store-home';
import { getHome } from '../../../server/store-pages';

const layout = getRouteApi('/(store)/_store');

export const Route = createFileRoute('/(store)/_store/')({
  loader: async () => {
    const result = await getHome();
    // The layout already answered for an unknown store; here the shell still renders.
    return result.status === 'ok' ? result.data : null;
  },
  component: Home,
});

function Home() {
  const store = layout.useLoaderData();
  return <StoreHome storeName={store.name} home={Route.useLoaderData()} />;
}
