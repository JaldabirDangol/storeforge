import { Outlet, createFileRoute } from '@tanstack/react-router';

/** Every dashboard page, signed in or not, stays out of search engines. */
export const Route = createFileRoute('/admin')({
  head: () => ({
    meta: [{ title: 'Dashboard · StoreForge' }, { name: 'robots', content: 'noindex' }],
  }),
  component: Outlet,
});
