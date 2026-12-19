import { createFileRoute, getRouteApi } from '@tanstack/react-router';
import { StitchHome } from '../../../features/store/stitch/stitch-home';
import stitchCss from '../../../features/store/stitch/home.css?url';
import { StoreShell } from '../../../features/store/store-shell';
import { StoreHome } from '../../../features/store/store-home';
import { getHome } from '../../../server/store-pages';

const layout = getRouteApi('/(store)/_store');

export const Route = createFileRoute('/(store)/_store/')({
  loader: async () => {
    const result = await getHome();
    // The layout already answered for an unknown store; here the shell still renders.
    return result.status === 'ok' ? result.data : null;
  },
  head: () => ({ links: [{ rel: 'stylesheet', href: stitchCss }] }),
  component: Home,
});

function Home() {
  const store = layout.useLoaderData();
  const home = Route.useLoaderData();
  // The designed page brings its own header and footer. A shop with no products keeps the plain one.
  if (home && home.latest.length > 0) return <StitchHome store={store} />;
  return (
    <StoreShell store={store}>
      <StoreHome storeName={store.name} home={home} />
    </StoreShell>
  );
}
