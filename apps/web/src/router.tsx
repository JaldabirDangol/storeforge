import { createRouter, type RouterOptions } from '@tanstack/react-router';
import { captureBrowserError, initBrowserMonitoring } from './features/monitoring/browser';
import { NotFound } from './features/not-found';
import { getCspNonce } from './server/csp';
import { routeTree } from './routeTree.gen';

/**
 * A short cross-fade between storefront pages (styles in features/store/motion.css). Filters and
 * sorting keep the page, and the dashboard opens its pages at once. A browser that cannot tell
 * these apart gets no transition.
 */
function pageTransition(): RouterOptions<typeof routeTree, 'never'>['defaultViewTransition'] {
  const supported =
    typeof window !== 'undefined' &&
    window.CSS?.supports?.('selector(:active-view-transition-type(page))');
  if (!supported) return false;
  return {
    types: ({ fromLocation, toLocation, pathChanged }) =>
      fromLocation && pathChanged && !toLocation.pathname.startsWith('/admin') ? ['page'] : false,
  };
}

export function getRouter() {
  initBrowserMonitoring();
  return createRouter({
    routeTree,
    ssr: { nonce: getCspNonce() },
    scrollRestoration: true,
    defaultPreload: 'intent',
    defaultViewTransition: pageTransition(),
    defaultNotFoundComponent: NotFound,
    // Errors an error boundary catches never reach window.onerror.
    defaultOnCatch: captureBrowserError,
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
