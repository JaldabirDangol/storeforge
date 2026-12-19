import { createFileRoute } from '@tanstack/react-router';
import { getRequestHost, getRequestProtocol } from '@tanstack/react-start/server';
import { seoResponse } from '../server/seo';

/** `/sitemap.xml` of the store this host serves. */
export const Route = createFileRoute('/sitemap.xml')({
  server: {
    handlers: {
      GET: () => seoResponse('sitemap', getRequestHost(), getRequestProtocol()),
    },
  },
});
