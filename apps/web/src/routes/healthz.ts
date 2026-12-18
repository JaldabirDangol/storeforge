import { createFileRoute } from '@tanstack/react-router';
import { healthResponse } from '../server/health';

/** Docker health check: plain 200 "ok", no API or database call. */
export const Route = createFileRoute('/healthz')({
  server: {
    handlers: {
      GET: () => healthResponse(),
    },
  },
});
