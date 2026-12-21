// Production server for the web app: `node server.mjs` after `vite build`.
//
// TanStack Start 1.170 builds a fetch handler (dist/server/server.js) and the
// browser assets (dist/client). Start's own Node preset needs Nitro, which is
// only published as a release candidate, so this file serves both with srvx
// (the server library Start itself uses) instead.
//
// Env: PORT (default 3001), HOST (default 0.0.0.0), API_INTERNAL_URL.
import { connectSources, createReporter } from '@storeforge/contracts/monitoring';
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

// Optional error reporting (SENTRY_DSN); does nothing when unset.
const reporter = createReporter({
  dsn: process.env.SENTRY_DSN,
  runtime: 'web',
  environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV,
  release: process.env.SENTRY_RELEASE,
});
if (process.env.SENTRY_DSN && !reporter.enabled) {
  console.warn('SENTRY_DSN is not a valid DSN: error reporting is off.');
}
process.on('uncaughtException', (error) => {
  console.error('web server crashed:', error);
  reporter.capture(error, { level: 'fatal' });
  void reporter.flush(2_000).finally(() => process.exit(1));
});

// Scripts run only from this origin, or inline with the request's own nonce. Styles allow
// inline because React sets `style` attributes (the store's brand colour among them).
const policy = (nonce) =>
  [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    // The browser posts its errors straight to the error service, when one is set.
    `connect-src ${connectSources(process.env.SENTRY_DSN)}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

async function render(request) {
  const nonce = randomBytes(16).toString('base64');
  // Always overwritten: a nonce a client sent is never used.
  request.headers.set('x-csp-nonce', nonce);
  const transaction = new URL(request.url).pathname;
  let response;
  try {
    response = await app.fetch(request);
  } catch (error) {
    reporter.capture(error, { transaction });
    throw error;
  }
  if (response.status >= 500 && reporter.enabled) {
    const failure = new Error(`server render answered ${response.status}`);
    // No useful frames here: the failure was handled inside the render.
    failure.stack = '';
    reporter.capture(failure, { transaction });
  }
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
