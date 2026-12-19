// Production server for the web app: `node server.mjs` after `vite build`.
//
// TanStack Start 1.170 builds a fetch handler (dist/server/server.js) and the
// browser assets (dist/client). Start's own Node preset needs Nitro, which is
// only published as a release candidate, so this file serves both with srvx
// (the server library Start itself uses) instead.
//
// Env: PORT (default 3001), HOST (default 0.0.0.0), API_INTERNAL_URL.
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { serve } from 'srvx';
import { staticMiddleware } from 'srvx/static';
import app from './dist/server/server.js';

const clientDir = fileURLToPath(new URL('./dist/client', import.meta.url));

// Hashed build assets never change under the same URL.
const assets = staticMiddleware({ dir: clientDir, maxAge: 31_536_000, immutable: true });
// Anything else in public/ (favicon, robots.txt) is revalidated.
const publicFiles = staticMiddleware({ dir: clientDir });

// Scripts run only from this origin, or inline with the request's own nonce. Styles allow
// inline because React sets `style` attributes (the store's brand colour among them).
const policy = (nonce) =>
  [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

async function render(request) {
  const nonce = randomBytes(16).toString('base64');
  // Always overwritten: a nonce a client sent is never used.
  request.headers.set('x-csp-nonce', nonce);
  const response = await app.fetch(request);
  if (!response.headers.get('content-type')?.startsWith('text/html')) return response;
  const headers = new Headers(response.headers);
  headers.set('content-security-policy', policy(nonce));
  return new Response(response.body, { status: response.status, headers });
}

serve({
  port: Number(process.env.PORT ?? 3001),
  hostname: process.env.HOST ?? '0.0.0.0',
  middleware: [
    (request, next) =>
      new URL(request.url).pathname.startsWith('/assets/')
        ? assets(request, next)
        : publicFiles(request, next),
  ],
  fetch: render,
});
