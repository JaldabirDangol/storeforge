import { HeadContent, Outlet, Scripts, createRootRoute } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { getPreferences } from '../server/preferences';
import appCss from '../styles.css?url';

export const Route = createRootRoute({
  // Read on the server from the request's cookies, so the first paint already
  // has the chosen theme (no flash) and the sidebar in its remembered width.
  beforeLoad: () => ({ preferences: getPreferences() }),
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { name: 'color-scheme', content: 'light dark' },
      { title: 'StoreForge' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'icon', href: '/favicon.ico', sizes: '32x32' },
    ],
  }),
  shellComponent: RootDocument,
  component: Outlet,
});

function RootDocument({ children }: { children: ReactNode }) {
  const { preferences } = Route.useRouteContext();
  const theme = preferences.theme === 'system' ? undefined : preferences.theme;
  return (
    <html lang="en" data-theme={theme}>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
