import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { QueryClient } from '@tanstack/react-query';
import { guestWishlist, tokens } from '@/state';
import {
  emptyCart,
  find,
  json,
  mockApi,
  problem,
  renderScreen,
  type Call,
} from '../account/testing/fetch-mock';
import { WishlistScreen } from './WishlistScreen';

const mockRouter = {
  back: jest.fn(),
  push: jest.fn(),
  replace: jest.fn(),
  navigate: jest.fn(),
  canGoBack: jest.fn(() => true),
};
jest.mock('expo-router', () => ({
  get router() {
    return mockRouter;
  },
  useLocalSearchParams: () => ({}),
  useFocusEffect: () => undefined,
}));

const NPR = (amount: number) => ({ amount, currency: 'NPR' });

function product(slug: string, title: string, variants: unknown[], options: unknown[] = []) {
  return {
    slug,
    title,
    description: null,
    seoTitle: null,
    seoDescription: null,
    images: [],
    brand: null,
    specifications: [],
    video: null,
    options,
    variants,
    category: null,
    related: [],
    delivery: [],
    reviews: { summary: null, stars: [], latest: [] },
  };
}

const mug = product('clay-mug', 'Clay mug', [
  { id: 'v-mug', values: [], price: NPR(80_000), compareAtPrice: null, inStock: true, left: 3 },
]);
const kurta = product(
  'blue-kurta',
  'Blue kurta',
  [
    {
      id: 'v-s',
      values: ['S'],
      price: NPR(240_000),
      compareAtPrice: null,
      inStock: false,
      left: null,
    },
    {
      id: 'v-m',
      values: ['M'],
      price: NPR(240_000),
      compareAtPrice: null,
      inStock: true,
      left: null,
    },
  ],
  [{ name: 'Size', values: ['S', 'M'] }],
);

let client: QueryClient;
let calls: Call[];

beforeEach(async () => {
  (require('expo-secure-store') as { __store: Map<string, string> }).__store.clear();
  tokens.resetForTests();
  guestWishlist.resetForTests();
  jest.clearAllMocks();
  await guestWishlist.load();
  await guestWishlist.add('gone-hat');
  await guestWishlist.add('blue-kurta');
  await guestWishlist.add('clay-mug');
  calls = mockApi(({ method, path, body }) => {
    if (path === '/api/v1/store/products/clay-mug') return json(mug);
    if (path === '/api/v1/store/products/blue-kurta') return json(kurta);
    if (path === '/api/v1/store/products/gone-hat') return problem(404, 'NOT_FOUND');
    if (method === 'POST' && path === '/api/v1/store/cart/items') {
      return json({ ...emptyCart, itemCount: (body as { quantity: number }).quantity });
    }
    return undefined;
  });
});

afterEach(async () => {
  await cleanup();
  client.clear();
});

describe('Wishlist (guest)', () => {
  it('shows each saved product as the API sells it now, and one that is gone', async () => {
    ({ client } = await renderScreen(<WishlistScreen />));
    expect(await screen.findByText('Clay mug')).toBeOnTheScreen();
    expect(await screen.findByText('Blue kurta')).toBeOnTheScreen();
    expect(screen.getByText('No longer available')).toBeOnTheScreen();
    expect(screen.getByText('Only 3 left')).toBeOnTheScreen();
    expect(screen.getByText('3 saved on this phone')).toBeOnTheScreen();
  });

  it('adds a single-variant product straight to the bag', async () => {
    ({ client } = await renderScreen(<WishlistScreen />));
    await fireEvent.press(await screen.findByRole('button', { name: 'Add Clay mug to your bag' }));
    await waitFor(() =>
      expect(find(calls, 'POST', '/api/v1/store/cart/items')[0]?.body).toEqual({
        variantId: 'v-mug',
        quantity: 1,
      }),
    );
    expect(await screen.findByText('Clay mug added to your bag')).toBeOnTheScreen();
  });

  it('asks for the size first when there is a choice, and skips sold-out sizes', async () => {
    ({ client } = await renderScreen(<WishlistScreen />));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Choose options for Blue kurta' }),
    );
    expect(await screen.findByText('Choose size')).toBeOnTheScreen();
    expect(screen.getByTestId('option-Size-S')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('option-Size-M'));
    await fireEvent.press(screen.getByTestId('variant-add'));
    await waitFor(() =>
      expect(find(calls, 'POST', '/api/v1/store/cart/items')[0]?.body).toEqual({
        variantId: 'v-m',
        quantity: 1,
      }),
    );
  });

  it('removes with undo', async () => {
    ({ client } = await renderScreen(<WishlistScreen />));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Remove Clay mug from wishlist' }),
    );
    expect(await screen.findByText('Clay mug removed from your wishlist')).toBeOnTheScreen();
    await waitFor(() => expect(guestWishlist.get()).not.toContain('clay-mug'));
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(guestWishlist.get()).toContain('clay-mug'));
  });
});
