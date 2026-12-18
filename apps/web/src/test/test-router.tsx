import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import type { ReactNode } from 'react';

/**
 * Test helper: renders `ui` inside a minimal in-memory router so <Link>
 * works and active states follow `path`.
 */
export function TestRouter({ ui, path = '/' }: { ui: ReactNode; path?: string }) {
  const rootRoute = createRootRoute({ component: () => ui });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  return <RouterProvider router={router} />;
}
