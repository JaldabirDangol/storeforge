import { act, cleanup, render, screen, waitFor } from '@testing-library/react-native';
import type { QueryClient } from '@tanstack/react-query';
import * as SecureStore from 'expo-secure-store';
import { Text } from 'react-native';
import { testQueryClient } from '../../test/render';
import { useCart } from '../data/cart';
import { useWishlist } from '../data/wishlist';
import { guestWishlist } from './guest-wishlist';
import { AppProviders } from './providers';
import { useSession, type SessionValue } from './session';
import { tokens } from './token-store';

const customer = {
  id: '9b2f3c1e-7a4d-4e5f-8a6b-1c2d3e4f5a6b',
  email: 'sita@example.com',
  name: 'Sita',
  phone: null,
  signInPhone: null,
  smsOrderUpdates: false,
  createdAt: '2026-12-01T00:00:00.000Z',
};
const cart = {
  lines: [],
  itemCount: 3,
  subtotal: { amount: 360_000, currency: 'NPR' },
  readyForCheckout: true,
  expiresAt: null,
};

type Call = { method: string; path: string; headers: Headers; body: unknown };
let calls: Call[] = [];

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

beforeEach(() => {
  calls = [];
  tokens.resetForTests();
  guestWishlist.resetForTests();
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const request = input as Request;
    const path = new URL(request.url).pathname;
    const text = request.method === 'GET' ? '' : await request.text();
    calls.push({
      method: request.method,
      path,
      headers: request.headers,
      body: text ? JSON.parse(text) : null,
    });
    if (path === '/api/v1/store/storefront') return json({ name: 'Himal', theme: null });
    if (path === '/api/v1/store/cart') return json(cart, 200, { 'X-Cart-Token': 'cart-abc' });
    if (path === '/api/v1/store/me') return json(customer);
    if (path === '/api/v1/store/me/wishlist' && request.method === 'POST') {
      return json({ slugs: ['blue-kurta', 'red-shawl'] });
    }
    if (path === '/api/v1/store/me/wishlist') return json({ slugs: ['blue-kurta', 'red-shawl'] });
    if (path === '/api/v1/store/auth/logout') return new Response(null, { status: 204 });
    return json({ title: 'Not found', status: 404, code: 'NOT_FOUND', requestId: 'x' }, 404);
  }) as typeof fetch;
});

let client: QueryClient;
afterEach(async () => {
  // Unmount first, then drop the cache: queries with a long gcTime keep a timer otherwise.
  await cleanup();
  client.clear();
});

let session: SessionValue;
function Probe() {
  session = useSession();
  const { itemCount } = useCart();
  const wishlist = useWishlist();
  return (
    <Text>
      {session.status}|{session.customer?.name ?? '-'}|bag {itemCount}|saved {wishlist.count}
    </Text>
  );
}

async function renderApp() {
  await render(
    <AppProviders
      queryClient={(client = testQueryClient())}
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 47, left: 0, right: 0, bottom: 34 },
      }}
    >
      <Probe />
    </AppProviders>,
  );
}

describe('SessionProvider', () => {
  it('starts signed out, shows the API cart count and keeps the cart token', async () => {
    await renderApp();
    await waitFor(() => expect(screen.getByText('signedOut|-|bag 3|saved 0')).toBeOnTheScreen());
    const cartCall = calls.find((c) => c.path === '/api/v1/store/cart')!;
    expect(cartCall.headers.get('X-Store-Id')).toBe('11111111-2222-4333-8444-555555555555');
    expect(cartCall.headers.get('Authorization')).toBeNull();
    expect(tokens.cart()).toBe('cart-abc');
  });

  it('signs in, merges the guest wishlist, and signs out cleanly', async () => {
    await guestWishlist.load();
    await guestWishlist.add('red-shawl');
    await renderApp();
    await waitFor(() => expect(screen.getByText('signedOut|-|bag 3|saved 1')).toBeOnTheScreen());

    await act(() => session.signIn('session-1', customer));
    await waitFor(() => expect(screen.getByText('signedIn|Sita|bag 3|saved 2')).toBeOnTheScreen());
    const merge = calls.find((c) => c.path === '/api/v1/store/me/wishlist' && c.method === 'POST')!;
    expect(merge.body).toEqual({ slugs: ['red-shawl'] });
    expect(merge.headers.get('Authorization')).toBe('Bearer session-1');
    expect(guestWishlist.get()).toEqual([]);
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
      expect.stringContaining('storeforge.session.'),
      'session-1',
      expect.anything(),
    );

    await act(() => session.signOut());
    await waitFor(() => expect(screen.getByText('signedOut|-|bag 3|saved 0')).toBeOnTheScreen());
    expect(calls.some((c) => c.path === '/api/v1/store/auth/logout')).toBe(true);
    expect(tokens.session()).toBeNull();
    // The cart token went with the session; the guest cart fetched after sign-out sent a new one.
    await waitFor(() => expect(tokens.cart()).toBe('cart-abc'));
  });
});
