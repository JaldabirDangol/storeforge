/**
 * The fetch every API call goes through. It adds what the api host needs from a native client
 * and reads the cart token back (docs/api/conventions.md: store routes on the api host).
 *
 * Request headers:
 * - `X-Store-Id`: the store (tenant) id, on every request.
 * - `Authorization: Bearer <token>`: when signed in.
 * - `X-Cart-Token`: when the app holds a cart token (guest or signed in).
 * - `X-Client: native`: on the sign-in verify calls, which then return `{ customer, token }`.
 *
 * Response: a non-empty `X-Cart-Token` header replaces the saved cart token; an empty one clears
 * it; no header leaves it as it is. A 401 to a request that carried a bearer token means the
 * session ended on the server: `onUnauthorized` clears it locally.
 *
 * Cookies are never sent or kept (`credentials: 'omit'`): the app authenticates with the bearer
 * token only.
 */

export const CART_TOKEN_HEADER = 'X-Cart-Token';

/** Paths that take `X-Client: native` and answer with the session token in the body. */
export const NATIVE_SIGN_IN_PATHS = [
  '/api/v1/store/auth/verify',
  '/api/v1/store/auth/phone/verify',
] as const;

export interface StoreFetchOptions {
  storeId: string;
  /** Current bearer token, or null for a guest. */
  getSessionToken: () => string | null;
  /** Current cart token, or null. */
  getCartToken: () => string | null;
  /** Called with the new cart token, or null when the server cleared it. */
  setCartToken: (token: string | null) => void;
  /**
   * Called on a 401 to a request that sent a bearer token, with that token, so a token that was
   * replaced in the meantime (a new sign-in) is not cleared.
   */
  onUnauthorized?: (token: string) => void;
  /** The underlying fetch; defaults to the global one. */
  fetch?: (input: Request) => Promise<Response>;
}

function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url.split('?')[0] ?? url;
  }
}

/** Builds the custom fetch passed to `createApiClient`. Pure apart from the callbacks. */
export function createStoreFetch(
  options: StoreFetchOptions,
): (input: Request) => Promise<Response> {
  const baseFetch = options.fetch ?? ((input: Request) => globalThis.fetch(input));

  return async (input: Request): Promise<Response> => {
    const headers = new Headers(input.headers);
    headers.set('X-Store-Id', options.storeId);
    if (!headers.has('Accept')) headers.set('Accept', 'application/json');

    const session = options.getSessionToken();
    if (session) headers.set('Authorization', `Bearer ${session}`);
    else headers.delete('Authorization');

    const cart = options.getCartToken();
    if (cart) headers.set(CART_TOKEN_HEADER, cart);
    else headers.delete(CART_TOKEN_HEADER);

    const path = pathOf(input.url);
    if ((NATIVE_SIGN_IN_PATHS as readonly string[]).includes(path)) {
      headers.set('X-Client', 'native');
    }
    // Never carry a cookie, whatever the platform's cookie store holds.
    headers.delete('Cookie');

    const request = new Request(input, { headers, credentials: 'omit' });
    const response = await baseFetch(request);

    const nextCart = response.headers.get(CART_TOKEN_HEADER);
    if (nextCart !== null) {
      const trimmed = nextCart.trim();
      options.setCartToken(trimmed.length > 0 ? trimmed : null);
    }

    if (response.status === 401 && session) options.onUnauthorized?.(session);
    return response;
  };
}
