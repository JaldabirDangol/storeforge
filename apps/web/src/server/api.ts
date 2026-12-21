/**
 * Calls the StoreForge API from the web server during SSR.
 *
 * The web app holds no business rules and never touches the database: every
 * read and write goes through `/api/v1` on the api container. During SSR the
 * shopper's or staff member's cookie is forwarded so the API applies the same
 * session, tenant and permission checks as for a browser request.
 *
 * Not used yet: the first loaders arrive with the auth and catalog modules.
 * Intended use, inside a server function or a loader that runs on the server:
 *
 *   const getProducts = createServerFn({ method: 'GET' }).handler(() =>
 *     apiFetch('/api/v1/products').then((res) => res.json()),
 *   );
 *
 * Store hosts: the API resolves the tenant from the request host. An SSR call
 * goes to API_INTERNAL_URL, so the shopper's host travels in X-Forwarded-Host,
 * which the API trusts only from loopback and private addresses (see
 * storefront.ts and docs/architecture/multi-tenancy.md).
 */
import { createServerOnlyFn } from '@tanstack/react-start';
import { getRequestHeader, getRequestIP } from '@tanstack/react-start/server';

export const DEFAULT_API_INTERNAL_URL = 'http://localhost:3000';

/** Base URL of the api container as seen from the web container. */
export function apiBaseUrl(env: Record<string, string | undefined> = process.env): string {
  const raw = env.API_INTERNAL_URL?.trim() || DEFAULT_API_INTERNAL_URL;
  return raw.replace(/\/+$/, '');
}

export interface ApiRequestOptions {
  baseUrl: string;
  /** The incoming request's Cookie header, forwarded as is. */
  cookie?: string | undefined;
  init?: RequestInit;
}

/**
 * Builds the Request for an API call. Only absolute paths on the API are
 * accepted, so a caller can never point the server at another host.
 */
export function buildApiRequest(
  path: string,
  { baseUrl, cookie, init }: ApiRequestOptions,
): Request {
  if (!path.startsWith('/') || path.startsWith('//')) {
    throw new TypeError(`API paths must start with a single "/", got ${JSON.stringify(path)}`);
  }
  const headers = new Headers(init?.headers);
  if (!headers.has('accept')) headers.set('accept', 'application/json');
  if (cookie) headers.set('cookie', cookie);
  return new Request(`${baseUrl}${path}`, { ...init, headers });
}

/** Server-only: fetches from the API, forwarding the current request's cookie. */
export const apiFetch = createServerOnlyFn((path: string, init?: RequestInit): Promise<Response> =>
  fetch(buildApiRequest(path, { baseUrl: apiBaseUrl(), cookie: getRequestHeader('cookie'), init })),
);

/**
 * Server-only: names the visitor on an SSR call, as the proxy told this server, so the api's
 * per-address limits count the visitor and not the web container. Caddy overwrites whatever
 * X-Forwarded-For a client sends.
 */
export const forwardClientAddress = createServerOnlyFn((headers: Headers): void => {
  const address = getRequestHeader('x-forwarded-for') ?? getRequestIP();
  if (address) headers.set('x-forwarded-for', address);
});
