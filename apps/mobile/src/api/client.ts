/**
 * The one API client of the app: `api.GET('/api/v1/store/...')`, typed from the OpenAPI document.
 * It talks to the api host (EXPO_PUBLIC_API_URL) with a bearer token, never with cookies.
 *
 * @example
 * import { api, unwrap } from '@/api';
 * const product = await unwrap(api.GET('/api/v1/store/products/{slug}', { params: { path: { slug } } }));
 */
import { createApiClient, type ApiClient } from '@storeforge/api-client';
import { env } from '../config/env';
import { tokens } from '../state/token-store';
import { createStoreFetch } from './middleware';

type UnauthorizedListener = (token: string) => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

/**
 * Called when the api answers 401 to a signed-in request (the session expired or was revoked).
 * The SessionProvider listens and signs out locally. Returns an unsubscribe function.
 */
export function onSessionExpired(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => unauthorizedListeners.delete(listener);
}

export interface CreateClientOptions {
  baseUrl?: string;
  storeId?: string;
  fetch?: (input: Request) => Promise<Response>;
}

/** Builds a client; the app uses the `api` singleton below, tests may build their own. */
export function createStoreApiClient(options: CreateClientOptions = {}): ApiClient {
  return createApiClient({
    baseUrl: options.baseUrl ?? env.apiUrl,
    fetch: createStoreFetch({
      storeId: options.storeId ?? env.storeId,
      getSessionToken: () => tokens.session(),
      getCartToken: () => tokens.cart(),
      setCartToken: (token) => void tokens.setCart(token),
      onUnauthorized: (token) => {
        for (const listener of unauthorizedListeners) listener(token);
      },
      ...(options.fetch ? { fetch: options.fetch } : {}),
    }),
  });
}

export const api: ApiClient = createStoreApiClient();
export type { ApiClient };
