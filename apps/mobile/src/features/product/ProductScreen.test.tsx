import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Share } from 'react-native';
import ProductScreen from '../../../app/product/[slug]';
import { guestWishlist } from '@/state/guest-wishlist';
import {
  cleanupScreen,
  emptyCart,
  json,
  mockApi,
  problem,
  product,
  renderScreen,
  resetDeviceState,
  type Call,
} from '../browse/test-helpers';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({})),
}));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(async () => undefined) }));

const ID = {
  redS: '00000000-0000-4000-8000-0000000000a1',
  redM: '00000000-0000-4000-8000-0000000000a2',
  blueS: '00000000-0000-4000-8000-0000000000b1',
};
const money = (amount: number) => ({ amount, currency: 'NPR' });

// Red/M is sold out; Blue/M does not exist.
const shawl = product({
  options: [
    { name: 'Colour', values: ['Red', 'Blue'] },
    { name: 'Size', values: ['S', 'M'] },
  ],
  variants: [
    {
      id: ID.redS,
      values: ['Red', 'S'],
      price: money(250_000),
      compareAtPrice: null,
      inStock: true,
      left: null,
    },
    {
      id: ID.redM,
      values: ['Red', 'M'],
      price: money(260_000),
      compareAtPrice: null,
      inStock: false,
      left: null,
    },
    {
      id: ID.blueS,
      values: ['Blue', 'S'],
      price: money(240_000),
      compareAtPrice: money(300_000),
      inStock: true,
      left: 2,
    },
  ],
  delivery: [
    {
      name: 'Kathmandu valley',
      regions: ['Kathmandu', 'Lalitpur'],
      rates: [{ name: 'Standard', price: money(0) }],
    },
  ],
  reviews: {
    summary: { average: 4.5, count: 2 },
    stars: [0, 0, 0, 1, 1],
    latest: [
      {
        rating: 5,
        title: 'Lovely',
        body: 'Very warm.',
        authorName: 'Asha',
        variantLabel: 'Red / S',
        createdAt: '2026-12-01T10:00:00.000Z',
        photos: [],
      },
    ],
  },
});

function cartWith(variantId: string, quantity: number, status = 'ok') {
  return {
    ...emptyCart,
    itemCount: quantity,
    lines: [
      {
        id: '00000000-0000-4000-8000-00000000c001',
        variantId,
        productTitle: 'Wool shawl',
        variantLabel: null,
        productSlug: 'wool-shawl',
        image: null,
        quantity,
        unitPrice: money(240_000),
        compareAtPrice: null,
        lineTotal: money(240_000 * quantity),
        status,
        availableQuantity: null,
      },
    ],
  };
}

function api(add?: (call: Call) => Response) {
  return mockApi((call) => {
    if (call.path === '/api/v1/store/products/wool-shawl') return json(shawl);
    if (call.path === '/api/v1/store/cart/items' && call.method === 'POST') {
      const body = call.body as { variantId: string; quantity: number };
      return add?.(call) ?? json(cartWith(body.variantId, body.quantity));
    }
    return undefined;
  });
}

beforeEach(() => {
  resetDeviceState();
  jest.mocked(useLocalSearchParams).mockReturnValue({ slug: 'wool-shawl' });
});
afterEach(cleanupScreen);

describe('Product detail', () => {
  it('shows what the API sent: price, stock, delivery, reviews', async () => {
    api();
    await renderScreen(<ProductScreen />);
    expect(await screen.findByTestId('product-title')).toHaveTextContent('Wool shawl');
    expect(screen.getAllByText('Rs 2,500').length).toBeGreaterThan(0);
    expect(screen.getByTestId('product-stock')).toHaveTextContent('In stock');
    expect(screen.getByText('Kathmandu valley · Standard')).toBeOnTheScreen();
    expect(screen.getByText('Free')).toBeOnTheScreen();
    expect(screen.getByText('Very warm.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /Rated 4.5 out of 5, 2 reviews/ })).toBeOnTheScreen();
  });

  it('disables combinations no variant can be bought in, and follows the chosen variant', async () => {
    api();
    await renderScreen(<ProductScreen />);
    await screen.findByTestId('product-title');

    // Red is chosen; Red/M exists but is sold out.
    expect(screen.getByRole('radio', { name: 'Colour Red' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Size S' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Size M, sold out' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Colour Blue' })).toBeEnabled();

    await fireEvent.press(screen.getByRole('radio', { name: 'Colour Blue' }));
    expect(screen.getByRole('radio', { name: 'Colour Blue' })).toBeChecked();
    // Blue/M does not exist at all.
    expect(screen.getByRole('radio', { name: 'Size M, unavailable' })).toBeDisabled();
    // Price, compare-at price and stock are Blue/S's own.
    expect(screen.getAllByText('Rs 2,400').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Rs 3,000').length).toBeGreaterThan(0);
    expect(screen.getByTestId('product-stock')).toHaveTextContent('Only 2 left');
  });

  it('adds the chosen variant and quantity to the bag and offers to view it', async () => {
    const calls = api();
    await renderScreen(<ProductScreen />);
    await screen.findByTestId('product-title');
    await fireEvent.press(screen.getByRole('radio', { name: 'Colour Blue' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Increase quantity of Wool shawl' }));
    // The API said only 2 are left, so the stepper stops there.
    expect(screen.getByRole('button', { name: 'Increase quantity of Wool shawl' })).toBeDisabled();

    await fireEvent.press(screen.getByTestId('add-to-bag'));
    expect(await screen.findByText('Added to your bag (2 items)')).toBeOnTheScreen();
    const add = calls.find((c) => c.path === '/api/v1/store/cart/items')!;
    expect(add.body).toEqual({ variantId: ID.blueS, quantity: 2 });

    await fireEvent.press(screen.getByRole('button', { name: 'View bag' }));
    expect(router.navigate).toHaveBeenCalledWith('/cart');
  });

  it('says what the API said when stock ran out, and buy now goes to checkout only on success', async () => {
    let refuse = true;
    api(() =>
      refuse
        ? problem(409, 'INSUFFICIENT_STOCK', 'Not enough stock', 'Only 1 left.')
        : json(cartWith(ID.redS, 1)),
    );
    await renderScreen(<ProductScreen />);
    await screen.findByTestId('product-title');

    await fireEvent.press(screen.getByTestId('buy-now'));
    expect(await screen.findByText('Only 1 left.')).toBeOnTheScreen();
    expect(router.push).not.toHaveBeenCalledWith('/checkout');

    refuse = false;
    await fireEvent.press(screen.getByTestId('buy-now'));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/checkout'));
  });

  it('toggles the wishlist heart (on the device for a guest)', async () => {
    api();
    await renderScreen(<ProductScreen />);
    await screen.findByTestId('product-title');
    const heart = screen.getByTestId('wishlist-toggle');
    expect(heart).toHaveAccessibleName('Save Wool shawl to wishlist');
    expect(heart).not.toBeSelected();

    await fireEvent.press(heart);
    await waitFor(() => expect(guestWishlist.get()).toEqual(['wool-shawl']));
    await waitFor(() =>
      expect(screen.getByTestId('wishlist-toggle')).toHaveAccessibleName(
        'Remove Wool shawl from wishlist',
      ),
    );
    expect(screen.getByTestId('wishlist-toggle')).toBeSelected();

    await fireEvent.press(screen.getByTestId('wishlist-toggle'));
    await waitFor(() => expect(guestWishlist.get()).toEqual([]));
  });

  it('shares the store web link', async () => {
    api();
    const share = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    await renderScreen(<ProductScreen />);
    await screen.findByTestId('product-title');
    await fireEvent.press(screen.getByRole('button', { name: 'Share' }));
    expect(share).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'https://shop.example.com/p/wool-shawl' }),
    );
  });

  it('says when the product is gone', async () => {
    mockApi();
    await renderScreen(<ProductScreen />);
    expect(await screen.findByText('This product is not available')).toBeOnTheScreen();
  });
});
