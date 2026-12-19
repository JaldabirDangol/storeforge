import { Outlet, createFileRoute, notFound, useLocation } from '@tanstack/react-router';
import { StoreNotFound, StoreUnavailable } from '../../features/store/store-errors';
import { headingFontLinks } from '../../features/store/heading-fonts';
import { StitchChrome } from '../../features/store/stitch/store-chrome';
import { StoreShell } from '../../features/store/store-shell';
import { getStorefront } from '../../server/storefront';

/** Pathless layout for every storefront page, server-rendered for SEO. */
export const Route = createFileRoute('/(store)/_store')({
  loader: async () => {
    const result = await getStorefront();
    if (result.status === 'not-found') throw notFound();
    if (result.status === 'unavailable') throw new Error('storefront unavailable');
    return result.store;
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: loaderData?.name ?? 'Shop' },
      // Pages with their own description (product, category) replace this one.
      ...(loaderData
        ? [{ name: 'description', content: `Shop online at ${loaderData.name}.` }]
        : []),
    ],
    links: headingFontLinks(loaderData?.headingFont),
  }),
  // Store settings change rarely; do not refetch on every client navigation.
  staleTime: 5 * 60_000,
  notFoundComponent: StoreNotFound,
  errorComponent: StoreUnavailable,
  component: StoreLayout,
});

function StoreLayout() {
  const store = Route.useLoaderData();
  const path = useLocation({ select: (l) => l.pathname });
  // The home page decides on its own chrome.
  if (path === '/') return <Outlet />;
  if (path.startsWith('/c/')) {
    return (
      <StitchChrome store={store} current={path}>
        <Outlet />
      </StitchChrome>
    );
  }
  return (
    <StoreShell store={store}>
      <Outlet />
    </StoreShell>
  );
}
