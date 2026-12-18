import createClient, { type Client } from 'openapi-fetch';
import type { components, operations, paths } from './schema.js';

export type { components, operations, paths };

/** Response body of every error from /api/v1 (RFC 9457). */
export type ProblemDetails = components['schemas']['ProblemDetails'];

export type ApiClient = Client<paths>;

export interface ApiClientOptions {
  /**
   * Origin the API is served from, for example `https://admin.example.com`.
   * Paths already include `/api/v1`. In the browser this is the page's own
   * origin: every host routes `/api/v1/*` to the api, so there is no CORS.
   */
  baseUrl: string;
  /** Custom fetch, for SSR (forwarding cookies) or tests. Defaults to the global fetch. */
  fetch?: (input: Request) => Promise<Response>;
}

/**
 * Typed client for /api/v1, generated from apps/api/openapi.json.
 *
 * @example
 * const api = createApiClient({ baseUrl: 'https://admin.example.com' });
 * const { data, error } = await api.GET('/api/v1/health/live');
 */
export function createApiClient(options: ApiClientOptions): ApiClient {
  return createClient<paths>({
    baseUrl: options.baseUrl.replace(/\/+$/, ''),
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
}
