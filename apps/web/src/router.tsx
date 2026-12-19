import { createRouter } from '@tanstack/react-router';
import { NotFound } from './features/not-found';
import { getCspNonce } from './server/csp';
import { routeTree } from './routeTree.gen';

export function getRouter() {
  return createRouter({
    routeTree,
    ssr: { nonce: getCspNonce() },
    scrollRestoration: true,
    defaultPreload: 'intent',
    defaultNotFoundComponent: NotFound,
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
