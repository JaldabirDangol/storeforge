import { createApiClient } from '@storeforge/api-client';
import { CART_TOKEN_HEADER, createStoreFetch, type StoreFetchOptions } from './middleware';
import { ApiError, unwrap } from './errors';

const STORE_ID = '11111111-2222-4333-8444-555555555555';
const API = 'https://api.example.com';

function setup(overrides: Partial<StoreFetchOptions> = {}, response?: Response) {
  const state = { session: null as string | null, cart: null as string | null };
  const sent: Request[] = [];
  const setCartToken = jest.fn((token: string | null) => {
    state.cart = token;
  });
  const onUnauthorized = jest.fn();
  const fetch = jest.fn(async (request: Request) => {
    sent.push(request);
    return response?.clone() ?? Response.json({ ok: true });
  });
  const storeFetch = createStoreFetch({
    storeId: STORE_ID,
    getSessionToken: () => state.session,
    getCartToken: () => state.cart,
    setCartToken,
    onUnauthorized,
    fetch,
    ...overrides,
  });
  return { state, sent, fetch, storeFetch, setCartToken, onUnauthorized };
}

describe('createStoreFetch: request headers', () => {
  it('always sends the store id and never cookies', async () => {
    const { storeFetch, sent } = setup();
    await storeFetch(new Request(`${API}/api/v1/store/cart`, { headers: { Cookie: 'a=b' } }));
    const request = sent[0]!;
    expect(request.headers.get('X-Store-Id')).toBe(STORE_ID);
    expect(request.headers.get('Cookie')).toBeNull();
    expect(request.headers.get('Authorization')).toBeNull();
    expect(request.headers.get(CART_TOKEN_HEADER)).toBeNull();
    expect(request.credentials).toBe('omit');
  });

  it('adds the bearer token and the cart token when the app holds them', async () => {
    const { storeFetch, sent, state } = setup();
    state.session = 'session-token';
    state.cart = 'cart-token';
    await storeFetch(new Request(`${API}/api/v1/store/me`));
    expect(sent[0]!.headers.get('Authorization')).toBe('Bearer session-token');
    expect(sent[0]!.headers.get(CART_TOKEN_HEADER)).toBe('cart-token');
  });

  it('marks only the sign-in verify calls as native', async () => {
    const { storeFetch, sent } = setup();
    await storeFetch(
      new Request(`${API}/api/v1/store/auth/verify`, { method: 'POST', body: '{}' }),
    );
    await storeFetch(
      new Request(`${API}/api/v1/store/auth/phone/verify`, { method: 'POST', body: '{}' }),
    );
    await storeFetch(new Request(`${API}/api/v1/store/auth/code`, { method: 'POST', body: '{}' }));
    expect(sent.map((r) => r.headers.get('X-Client'))).toEqual(['native', 'native', null]);
  });

  it('keeps the method and body', async () => {
    const { storeFetch, sent } = setup();
    await storeFetch(
      new Request(`${API}/api/v1/store/cart/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ variantId: 'v1', quantity: 2 }),
      }),
    );
    expect(sent[0]!.method).toBe('POST');
    expect(sent[0]!.headers.get('Content-Type')).toBe('application/json');
    await expect(sent[0]!.json()).resolves.toEqual({ variantId: 'v1', quantity: 2 });
  });
});

describe('createStoreFetch: X-Cart-Token response header', () => {
  it('saves a non-empty token', async () => {
    const { storeFetch, setCartToken, state } = setup(
      {},
      Response.json({}, { headers: { [CART_TOKEN_HEADER]: 'new-cart' } }),
    );
    await storeFetch(new Request(`${API}/api/v1/store/cart/items`, { method: 'POST', body: '{}' }));
    expect(setCartToken).toHaveBeenCalledWith('new-cart');
    expect(state.cart).toBe('new-cart');
  });

  it('clears the token on an empty value', async () => {
    const { storeFetch, setCartToken, state } = setup(
      {},
      Response.json({}, { headers: { [CART_TOKEN_HEADER]: '' } }),
    );
    state.cart = 'old';
    await storeFetch(new Request(`${API}/api/v1/store/cart`));
    expect(setCartToken).toHaveBeenCalledWith(null);
    expect(state.cart).toBeNull();
  });

  it('leaves the token alone when the header is absent', async () => {
    const { storeFetch, setCartToken, state } = setup();
    state.cart = 'kept';
    await storeFetch(new Request(`${API}/api/v1/store/storefront`));
    expect(setCartToken).not.toHaveBeenCalled();
    expect(state.cart).toBe('kept');
  });
});

describe('createStoreFetch: 401', () => {
  const unauthorized = () =>
    Response.json(
      {
        type: 'about:blank',
        title: 'Unauthorized',
        status: 401,
        code: 'UNAUTHORIZED',
        requestId: 'r1',
      },
      { status: 401, headers: { 'Content-Type': 'application/problem+json' } },
    );

  it('reports the expired token when a signed-in request gets 401', async () => {
    const { storeFetch, state, onUnauthorized } = setup({}, unauthorized());
    state.session = 'expired-token';
    await storeFetch(new Request(`${API}/api/v1/store/me`));
    expect(onUnauthorized).toHaveBeenCalledWith('expired-token');
  });

  it('does nothing for a guest', async () => {
    const { storeFetch, onUnauthorized } = setup({}, unauthorized());
    await storeFetch(new Request(`${API}/api/v1/store/me`));
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});

describe('through the generated client', () => {
  it('sends the headers and turns a problem body into an ApiError', async () => {
    const problem = {
      type: 'https://docs.example.com/errors/insufficient-stock',
      title: 'Not enough stock',
      status: 409,
      code: 'INSUFFICIENT_STOCK',
      detail: 'Only 2 left of Blue / M',
      errors: [{ path: 'quantity', code: 'too_big' }],
      requestId: '01JF',
    };
    const { storeFetch, sent, state } = setup(
      {},
      Response.json(problem, {
        status: 409,
        headers: { 'Content-Type': 'application/problem+json', 'Retry-After': '3' },
      }),
    );
    state.cart = 'cart-1';
    const api = createApiClient({ baseUrl: API, fetch: storeFetch });

    const error = await unwrap(
      api.PATCH('/api/v1/store/cart/items/{itemId}', {
        params: { path: { itemId: 'line-1' } },
        body: { quantity: 5 },
      }),
    ).catch((e: unknown) => e);

    expect(sent[0]!.url).toBe(`${API}/api/v1/store/cart/items/line-1`);
    expect(sent[0]!.headers.get(CART_TOKEN_HEADER)).toBe('cart-1');
    expect(error).toBeInstanceOf(ApiError);
    const apiError = error as ApiError;
    expect(apiError).toMatchObject({
      kind: 'http',
      status: 409,
      code: 'INSUFFICIENT_STOCK',
      title: 'Not enough stock',
      detail: 'Only 2 left of Blue / M',
      requestId: '01JF',
      retryAfter: 3,
    });
    expect(apiError.fieldError('quantity')).toEqual({ path: 'quantity', code: 'too_big' });
    expect(apiError.isClientError).toBe(true);
  });

  it('returns the data of a successful call', async () => {
    const cart = {
      lines: [],
      itemCount: 0,
      subtotal: { amount: 0, currency: 'NPR' },
      readyForCheckout: false,
      expiresAt: null,
    };
    const { storeFetch } = setup({}, Response.json(cart));
    const api = createApiClient({ baseUrl: API, fetch: storeFetch });
    await expect(unwrap(api.GET('/api/v1/store/cart'))).resolves.toEqual(cart);
  });

  it('turns a failed connection into a network ApiError', async () => {
    const { storeFetch } = setup({
      fetch: async () => {
        throw new TypeError('Network request failed');
      },
    });
    const api = createApiClient({ baseUrl: API, fetch: storeFetch });
    const error = (await unwrap(api.GET('/api/v1/store/cart')).catch(
      (e: unknown) => e,
    )) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.isNetwork).toBe(true);
    expect(error.code).toBe('NETWORK_ERROR');
  });
});
