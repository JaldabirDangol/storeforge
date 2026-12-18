import { createFileRoute, getRouteApi } from '@tanstack/react-router';
import { StoreHome } from '../../../features/store/store-home';

const storeRoute = getRouteApi('/(store)/_store');

/** Store home; its title is the store name, set by the layout. */
export const Route = createFileRoute('/(store)/_store/')({
  component: StoreIndex,
});

function StoreIndex() {
  const store = storeRoute.useLoaderData();
  return <StoreHome storeName={store.name} />;
}
