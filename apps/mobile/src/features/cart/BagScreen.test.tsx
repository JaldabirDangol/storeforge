import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { useNetInfo } from '@react-native-community/netinfo';
import { router } from 'expo-router';
import type { Cart } from '@/api';
import { writeCache } from '@/state/offline-cache';
import {
  cartOf,
  cleanupApp,
  json,
  line,
  mockApi,
  NPR,
  problem,
  renderInApp,
  resetPurchaseTest,
} from '../checkout/testing';
import { BagScreen } from './BagScreen';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn() },
}));

const kurta = line();
const shawl = line({
  id: '0d8c7d0e-0000-4000-8000-000000000002',
  variantId: '0d8c7d0e-0000-4000-8000-0000000000a2',
  productTitle: 'Red pashmina shawl',
  variantLabel: null,
  productSlug: 'red-shawl',
  quantity: 1,
  unitPrice: NPR(450_000),
  lineTotal: NPR(450_000),
});

let current: Cart;

/** A small stand-in for the cart API: every change answers with the whole cart. */
function cartApi() {
  return mockApi(async (call) => {
    if (call.path === '/api/v1/store/cart' && call.method === 'GET') return json(current);
    const item = /^\/api\/v1\/store\/cart\/items\/(.+)$/.exec(call.path)?.[1];
    if (item && call.method === 'PATCH') {
      const quantity = (call.body as { quantity: number }).quantity;
      current = cartOf(
        current.lines.map((l) =>
          l.id === item
            ? { ...l, quantity, lineTotal: NPR((l.unitPrice?.amount ?? 0) * quantity) }
            : l,
        ),
      );
      return json(current);
    }
    if (item && call.method === 'DELETE') {
      current = cartOf(current.lines.filter((l) => l.id !== item));
      return json(current);
    }
    if (call.path === '/api/v1/store/cart/items' && call.method === 'POST') {
      const body = call.body as { variantId: string; quantity: number };
      const back = [kurta, shawl].find((l) => l.variantId === body.variantId)!;
      current = cartOf([...current.lines, { ...back, quantity: body.quantity }]);
      return json(current);
    }
    if (call.path === '/api/v1/store/recommendations') {
      return json({
        personalised: false,
        sections: [
          {
            strategy: 'trending',
            title: 'Popular right now',
            products: [
              {
                slug: 'yak-wool-hat',
                title: 'Yak wool hat',
                priceFrom: NPR(90_000),
                priceVaries: false,
                compareAtPrice: null,
                inStock: true,
                image: null,
                brand: null,
                subcategory: null,
                summary: null,
                options: [],
                quickAddVariantId: null,
                rating: null,
              },
            ],
          },
        ],
      });
    }
    return undefined;
  });
}

beforeEach(() => {
  resetPurchaseTest();
  current = cartOf([kurta, shawl]);
});

afterEach(cleanupApp);

describe('BagScreen', () => {
  it('shows the lines, the subtotal and item count as the API sends them', async () => {
    cartApi();
    await renderInApp(<BagScreen />);
    expect(await screen.findByText('Blue cotton kurta')).toBeOnTheScreen();
    expect(screen.getByText('M / Blue')).toBeOnTheScreen();
    expect(screen.getByText('Red pashmina shawl')).toBeOnTheScreen();
    expect(screen.getByText('Subtotal (3 items)')).toBeOnTheScreen();
    expect(screen.getByText('Rs 6,900')).toBeOnTheScreen();
    expect(
      screen.getByText('Delivery, codes and points are calculated at checkout.'),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId('bag-total')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Checkout' }));
    expect(router.push).toHaveBeenCalledWith('/checkout');
  });

  it('shows applied offers, free delivery and the new total as the API sends them', async () => {
    current = cartOf([{ ...kurta, discount: NPR(24_000) }, shawl], {
      discounts: [
        { kind: 'product_discount', name: 'Festival 10% off', amount: NPR(24_000) },
        { kind: 'free_shipping', name: 'Free delivery over Rs 5,000', amount: NPR(15_000) },
      ],
      freeShipping: true,
      total: NPR(666_000),
    });
    cartApi();
    await renderInApp(<BagScreen />);
    expect(await screen.findByText('Festival 10% off')).toBeOnTheScreen();
    expect(screen.getByText('\u2212Rs 240')).toBeOnTheScreen();
    expect(screen.getByText('Offer saves Rs 240')).toBeOnTheScreen();
    expect(screen.getByText('Free delivery over Rs 5,000')).toBeOnTheScreen();
    expect(screen.getByText('Free delivery')).toBeOnTheScreen();
    expect(within(screen.getByTestId('bag-total')).getByText('Rs 6,660')).toBeOnTheScreen();
    expect(screen.getByText('Codes and points are applied at checkout.')).toBeOnTheScreen();
  });

  it('changes a quantity through the API and shows its new total', async () => {
    const calls = cartApi();
    await renderInApp(<BagScreen />);
    await screen.findByText('Blue cotton kurta');
    await fireEvent.press(
      screen.getByRole('button', { name: 'Increase quantity of Blue cotton kurta, M / Blue' }),
    );
    await waitFor(() => expect(screen.getByText('Subtotal (4 items)')).toBeOnTheScreen());
    const patch = calls.find((c) => c.method === 'PATCH')!;
    expect(patch.path).toBe(`/api/v1/store/cart/items/${kurta.id}`);
    expect(patch.body).toEqual({ quantity: 3 });
    expect(screen.getByText('Rs 8,100')).toBeOnTheScreen();
  });

  it('removes a line and puts the same variant and quantity back with Undo', async () => {
    const calls = cartApi();
    await renderInApp(<BagScreen />);
    await screen.findByText('Blue cotton kurta');
    await fireEvent.press(
      screen.getByRole('button', { name: 'Remove Blue cotton kurta, M / Blue' }),
    );

    await waitFor(() => expect(screen.queryByText('Blue cotton kurta')).toBeNull());
    expect(calls.some((c) => c.method === 'DELETE' && c.path.endsWith(kurta.id))).toBe(true);
    expect(await screen.findByText('Blue cotton kurta removed from your bag')).toBeOnTheScreen();
    await waitFor(() => expect(screen.getByText('Subtotal (1 item)')).toBeOnTheScreen());

    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(screen.getByText('Blue cotton kurta')).toBeOnTheScreen());
    const add = calls.find((c) => c.method === 'POST' && c.path === '/api/v1/store/cart/items')!;
    expect(add.body).toEqual({ variantId: kurta.variantId, quantity: 2 });
    expect(screen.getByText('Subtotal (3 items)')).toBeOnTheScreen();
  });

  it('brings a line back when the API refuses to remove it', async () => {
    cartApi();
    const fetchMock = globalThis.fetch as jest.Mock;
    const real = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input: Request) =>
      input.method === 'DELETE' ? problem(500, 'INTERNAL') : real(input),
    );
    await renderInApp(<BagScreen />);
    await screen.findByText('Blue cotton kurta');
    await fireEvent.press(
      screen.getByRole('button', { name: 'Remove Blue cotton kurta, M / Blue' }),
    );
    expect(
      await screen.findByText('Blue cotton kurta could not be removed. Try again.'),
    ).toBeOnTheScreen();
    expect(screen.getByText('Blue cotton kurta')).toBeOnTheScreen();
  });

  it('saves a line for later: adds it to the wishlist, then removes it', async () => {
    const calls = cartApi();
    await renderInApp(<BagScreen />);
    await screen.findByText('Red pashmina shawl');
    await fireEvent.press(
      screen.getByRole('button', { name: 'Save Red pashmina shawl for later' }),
    );
    await waitFor(() => expect(screen.queryByText('Red pashmina shawl')).toBeNull());
    expect(await screen.findByText('Red pashmina shawl moved to your wishlist')).toBeOnTheScreen();
    expect(calls.some((c) => c.method === 'DELETE' && c.path.endsWith(shawl.id))).toBe(true);
  });

  it('explains line problems and keeps checkout off until they are fixed', async () => {
    current = cartOf([
      line({ status: 'insufficient_stock', quantity: 3, availableQuantity: 1 }),
      line({
        id: '0d8c7d0e-0000-4000-8000-000000000003',
        productTitle: 'Old teapot',
        variantLabel: null,
        productSlug: null,
        status: 'unavailable',
        unitPrice: null,
        lineTotal: null,
      }),
    ]);
    const calls = cartApi();
    await renderInApp(<BagScreen />);
    expect(await screen.findByText('Only 1 left')).toBeOnTheScreen();
    expect(screen.getByText('Unavailable')).toBeOnTheScreen();
    expect(
      screen.getByText('Some items need attention. Update or remove them to check out.'),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Checkout' })).toBeDisabled();
    // An unavailable line has no product to save.
    expect(screen.queryByRole('button', { name: 'Save Old teapot for later' })).toBeNull();

    await fireEvent.press(
      screen.getByRole('button', { name: 'Change quantity of Blue cotton kurta, M / Blue to 1' }),
    );
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ quantity: 1 }),
    );
  });

  it('shows an empty bag with suggested products', async () => {
    current = cartOf([]);
    cartApi();
    await renderInApp(<BagScreen />);
    expect(await screen.findByText('Your bag is empty')).toBeOnTheScreen();
    expect(await screen.findByText('Popular right now')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: /Yak wool hat/ }));
    expect(router.push).toHaveBeenCalledWith('/product/yak-wool-hat');
    expect(screen.queryByRole('button', { name: 'Checkout' })).toBeNull();
  });

  it('offline: shows the saved bag read only', async () => {
    const offline = { isConnected: false, isInternetReachable: false, type: 'none', details: null };
    (useNetInfo as jest.Mock).mockReturnValue(offline);
    await writeCache('cart', cartOf([kurta]), Date.now() - 60_000);
    mockApi(() => {
      throw new TypeError('Network request failed');
    });
    try {
      await renderInApp(<BagScreen />);
      expect(await screen.findByText('Blue cotton kurta')).toBeOnTheScreen();
      expect(screen.getByText('You are offline')).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Checkout' })).toBeDisabled();
      expect(
        screen.getByRole('button', { name: 'Remove Blue cotton kurta, M / Blue' }),
      ).toBeDisabled();
      const row = screen.getByTestId(`cart-line-${kurta.id}`);
      expect(
        within(row).getByRole('button', {
          name: 'Increase quantity of Blue cotton kurta, M / Blue',
        }),
      ).toBeDisabled();
    } finally {
      (useNetInfo as jest.Mock).mockReturnValue({
        type: 'cellular',
        isConnected: true,
        isInternetReachable: true,
        details: null,
      });
      await act(async () => undefined);
    }
  });
});
