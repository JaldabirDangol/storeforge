import {
  Outlet,
  createFileRoute,
  notFound,
  useLocation,
  useRouterState,
} from '@tanstack/react-router';
import { useEffect } from 'react';
import { Analytics } from '../../features/store/analytics';
import { CompareBar } from '../../features/store/compare-bar';
import { keepReferralCode } from '../../features/loyalty/referral-code';
import { appearanceProps } from '../../features/store/appearance';
import { StoreNotFound, StoreUnavailable } from '../../features/store/store-errors';
import { headingFontLinks } from '../../features/store/heading-fonts';
import { StitchChrome } from '../../features/store/stitch/store-chrome';
import { getStorefront } from '../../server/storefront';
import '../../features/store/appearance.css';

/** The merchant's logo when this host serves it (the CSP allows no other), else the default. */
const faviconOf = (logoUrl: string | null | undefined): string =>
  logoUrl?.startsWith('/') ? logoUrl : '/favicon.ico';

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
        ? [
            { name: 'description', content: `Shop online at ${loaderData.name}.` },
            // The product page replaces the type, title, description and picture.
            { property: 'og:site_name', content: loaderData.name },
            { property: 'og:type', content: 'website' },
            { property: 'og:title', content: loaderData.name },
            { property: 'og:description', content: `Shop online at ${loaderData.name}.` },
            { name: 'twitter:card', content: 'summary' },
          ]
        : []),
    ],
    links: [
      ...headingFontLinks(loaderData?.headingFont),
      { rel: 'icon', href: faviconOf(loaderData?.logoUrl) },
    ],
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
  // A product page marks its category in the header.
  const category = useRouterState({
    select: (s) =>
      (s.matches.at(-1)?.loaderData as { category?: { slug?: string } } | undefined)?.category
        ?.slug,
  });
  const product = path.startsWith('/p/');
  useEffect(() => keepReferralCode(window.location.search), []);
  return (
    // Carries the merchant's look for appearance.css; `contents` adds no box of its own.
    <div className="contents" {...appearanceProps(store.appearance)}>
      <StitchChrome
        store={store}
        current={product && category ? `/c/${category}` : path}
        designed={
          product ||
          path === '/' ||
          path.startsWith('/c/') ||
          path.startsWith('/collections/') ||
          path === '/search' ||
          path === '/compare' ||
          path === '/wishlist'
        }
      >
        <Outlet />
        {product || ['/compare', '/cart', '/checkout'].includes(path) ? null : <CompareBar />}
      </StitchChrome>
      <Analytics analytics={store.analytics} />
    </div>
  );
}
