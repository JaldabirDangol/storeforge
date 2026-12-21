import { HeadContent, Outlet, Scripts, createRootRoute, useLocation } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { errorReportingMeta } from '../server/monitoring';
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
      ...errorReportingMeta(),
    ],
    // Without an icon link the browser asks for /favicon.ico; the storefront names its own.
    links: [{ rel: 'stylesheet', href: appCss }],
  }),
  shellComponent: RootDocument,
  component: Outlet,
});

function RootDocument({ children }: { children: ReactNode }) {
  const { preferences } = Route.useRouteContext();
  // The dark theme is the dashboard's; the storefront has one look, the design's.
  const admin = useLocation({ select: (l) => l.pathname.startsWith('/admin') });
  const chosen = preferences.theme === 'system' ? undefined : preferences.theme;
  const theme = admin ? chosen : 'light';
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
