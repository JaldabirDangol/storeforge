import { createFileRoute } from '@tanstack/react-router';
import { getRequestHost, getRequestProtocol } from '@tanstack/react-start/server';
import { seoResponse } from '../server/seo';

/** `/robots.txt` of the store this host serves. */
export const Route = createFileRoute('/robots.txt')({
  server: {
    handlers: {
      GET: () => seoResponse('robots', getRequestHost(), getRequestProtocol()),
    },
  },
});
