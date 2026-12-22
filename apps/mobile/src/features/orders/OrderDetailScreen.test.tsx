import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { QueryClient } from '@tanstack/react-query';
import { guestOrders } from '@/features/checkout/guest-orders';
import { queryKeys, tokens } from '@/state';
import {
  emptyCart,
  find,
  json,
  mockApi,
  problem,
  renderScreen,
  type Call,
} from '../account/testing/fetch-mock';
import { OrderDetailScreen } from './OrderDetailScreen';

const mockRouter = {
  back: jest.fn(),
  push: jest.fn(),
  replace: jest.fn(),
  navigate: jest.fn(),
  canGoBack: jest.fn(() => true),
};
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  get router() {
    return mockRouter;
  },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: () => undefined,
}));

const ORDER_ID = '0f0e0d0c-0b0a-4908-8706-050403020100';
const NPR = (amount: number) => ({ amount, currency: 'NPR' });

function order(overrides: Record<string, unknown> = {}) {
  return {
    id: ORDER_ID,
    number: 1042,
    status: 'pending',
    createdAt: '2026-12-20T08:30:00.000Z',
    email: 'sita@example.com',
    name: 'Sita Sharma',
    phone: '9841234567',
    province: 'Bagmati',
    district: 'Kathmandu',
    municipality: 'Kathmandu Metropolitan City',
    street: 'Thamel Marg 12',
    landmark: null,
    lines: [
      {
        productTitle: 'Pashmina shawl',
        variantLabel: 'Red',
        unitPrice: NPR(450_000),
        quantity: 2,
        lineTotal: NPR(900_000),
      },
    ],
    subtotal: NPR(900_000),
    discount: null,
    discounts: [],
    delivery: { zoneName: 'Kathmandu valley', rateName: 'Standard', price: NPR(15_000) },
    total: NPR(915_000),
    fulfillment: null,
    payment: { method: 'cod', status: 'pending', instructions: null, canPayOnline: false },
    ...overrides,
  };
}

const noReturns = { blocked: 'not_delivered', windowEndsAt: null, items: [], returns: [] };

let client: QueryClient;
let calls: Call[];

beforeEach(async () => {
  mockParams = { id: ORDER_ID };
  (require('expo-secure-store') as { __store: Map<string, string> }).__store.clear();
  tokens.resetForTests();
  guestOrders.resetForTests();
  jest.clearAllMocks();
});

afterEach(async () => {
  await cleanup();
  client.clear();
});

async function show() {
  ({ client } = await renderScreen(<OrderDetailScreen />));
}

describe('Order detail', () => {
  it('reads a guest order with the token from the link, never the account route', async () => {
    mockParams = { id: ORDER_ID, token: 'link-token-abc' };
    calls = mockApi(({ path }) => {
      if (path === `/api/v1/store/orders/${ORDER_ID}`) return json(order());
      if (path === `/api/v1/store/orders/${ORDER_ID}/returns`) return json(noReturns);
      return undefined;
    });
    await show();
    expect(await screen.findByText('Thamel Marg 12')).toBeOnTheScreen();
    const read = find(calls, 'GET', `/api/v1/store/orders/${ORDER_ID}`)[0]!;
    expect(read.headers.get('x-order-token')).toBe('link-token-abc');
    expect(find(calls, 'GET', `/api/v1/store/me/orders/${ORDER_ID}`)).toHaveLength(0);
    expect(screen.getByText('Rs 9,150')).toBeOnTheScreen();
    // A guest has no cancel or reorder.
    expect(screen.queryByTestId('order-cancel')).toBeNull();
    expect(screen.queryByTestId('order-again')).toBeNull();
  });

  it('shows each offer as a discount line and free delivery', async () => {
    mockParams = { id: ORDER_ID, token: 'link-token-abc' };
    calls = mockApi(({ path }) => {
      if (path === `/api/v1/store/orders/${ORDER_ID}`)
        return json(
          order({
            discount: { code: 'SAVE10', amount: NPR(50_000) },
            discounts: [
              { kind: 'product_discount', name: 'Festival sale', amount: NPR(90_000) },
              { kind: 'code', name: 'SAVE10', amount: NPR(50_000) },
              { kind: 'free_shipping', name: 'Free delivery', amount: NPR(15_000) },
            ],
            delivery: { zoneName: 'Kathmandu valley', rateName: 'Standard', price: NPR(0) },
            total: NPR(760_000),
          }),
        );
      if (path === `/api/v1/store/orders/${ORDER_ID}/returns`) return json(noReturns);
      return undefined;
    });
    await show();
    expect(await screen.findByLabelText('Festival sale, \u2212Rs 900')).toBeOnTheScreen();
    expect(screen.getByLabelText('Discount (SAVE10), \u2212Rs 500')).toBeOnTheScreen();
    expect(screen.getByLabelText('Delivery (Free delivery), Free')).toBeOnTheScreen();
    // The code is listed once, not again from the older single `discount` field.
    expect(screen.getAllByText('Discount (SAVE10)')).toHaveLength(1);
  });

  it('uses the token saved on this phone for a signed-out guest', async () => {
    await guestOrders.add({
      orderId: ORDER_ID,
      number: 1042,
      accessToken: 'saved-token-xyz',
      placedAt: new Date().toISOString(),
    });
    calls = mockApi(({ path }) => {
      if (path === `/api/v1/store/orders/${ORDER_ID}`) return json(order());
      if (path === `/api/v1/store/orders/${ORDER_ID}/returns`) return json(noReturns);
      return undefined;
    });
    await show();
    expect(await screen.findByText('Thamel Marg 12')).toBeOnTheScreen();
    expect(
      find(calls, 'GET', `/api/v1/store/orders/${ORDER_ID}`)[0]!.headers.get('x-order-token'),
    ).toBe('saved-token-xyz');
  });

  it('asks a signed-out shopper without a saved token to sign in', async () => {
    calls = mockApi(() => undefined);
    await show();
    expect(await screen.findByText('Order not found')).toBeOnTheScreen();
    expect(calls.some((c) => c.path.includes(ORDER_ID))).toBe(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/sign-in',
      params: { next: `/orders/${ORDER_ID}` },
    });
  });

  describe('signed in', () => {
    beforeEach(async () => {
      await tokens.setSession('session-1');
    });

    it('cancels a pending order after confirming', async () => {
      calls = mockApi(({ method, path }) => {
        if (path === `/api/v1/store/me/orders/${ORDER_ID}`) return json(order());
        if (path === `/api/v1/store/me/orders/${ORDER_ID}/returns`) return json(noReturns);
        if (method === 'POST' && path === `/api/v1/store/me/orders/${ORDER_ID}/cancel`) {
          return json(order({ status: 'cancelled' }));
        }
        return undefined;
      });
      await show();
      await fireEvent.press(await screen.findByTestId('order-cancel'));
      const sheet = await screen.findByText('Cancel order #1042?');
      expect(sheet).toBeOnTheScreen();
      await fireEvent.press(screen.getByTestId('confirm-sheet-confirm'));
      await waitFor(() =>
        expect(find(calls, 'POST', `/api/v1/store/me/orders/${ORDER_ID}/cancel`)).toHaveLength(1),
      );
      expect(
        find(calls, 'POST', `/api/v1/store/me/orders/${ORDER_ID}/cancel`)[0]!.headers.get(
          'Authorization',
        ),
      ).toBe('Bearer session-1');
      expect(await screen.findByText('Order #1042 was cancelled')).toBeOnTheScreen();
      await waitFor(() => expect(screen.queryByTestId('order-cancel')).toBeNull());
    });

    it('explains when the store has already confirmed the order', async () => {
      calls = mockApi(({ method, path }) => {
        if (path === `/api/v1/store/me/orders/${ORDER_ID}`) return json(order());
        if (path === `/api/v1/store/me/orders/${ORDER_ID}/returns`) return json(noReturns);
        if (method === 'POST' && path === `/api/v1/store/me/orders/${ORDER_ID}/cancel`) {
          return problem(409, 'ORDER_NOT_CANCELLABLE');
        }
        return undefined;
      });
      await show();
      await fireEvent.press(await screen.findByTestId('order-cancel'));
      await fireEvent.press(await screen.findByTestId('confirm-sheet-confirm'));
      expect(
        await screen.findByText(
          'This order can no longer be cancelled. The store may have confirmed it already.',
        ),
      ).toBeOnTheScreen();
    });

    it('orders again, shows what could not be added, then goes to the bag', async () => {
      const cart = { ...emptyCart, itemCount: 1 };
      calls = mockApi(({ method, path }) => {
        if (path === `/api/v1/store/me/orders/${ORDER_ID}`) {
          return json(order({ status: 'fulfilled' }));
        }
        if (path === `/api/v1/store/me/orders/${ORDER_ID}/returns`) return json(noReturns);
        if (method === 'POST' && path === `/api/v1/store/me/orders/${ORDER_ID}/reorder`) {
          return json({
            cart,
            missed: [
              { productTitle: 'Pashmina shawl', variantLabel: 'Red', requested: 2, added: 1 },
            ],
          });
        }
        return undefined;
      });
      await show();
      await fireEvent.press(await screen.findByTestId('order-again'));
      expect(await screen.findByText('Not everything could be added')).toBeOnTheScreen();
      expect(screen.getByText('1 of 2 added')).toBeOnTheScreen();
      expect(client.getQueryData(queryKeys.cart)).toEqual(cart);
      await fireEvent.press(screen.getByRole('button', { name: 'Go to your bag' }));
      expect(mockRouter.navigate).toHaveBeenCalledWith('/cart');
    });

    it('goes straight to the bag when everything was added', async () => {
      calls = mockApi(({ method, path }) => {
        if (path === `/api/v1/store/me/orders/${ORDER_ID}`) {
          return json(order({ status: 'fulfilled' }));
        }
        if (path === `/api/v1/store/me/orders/${ORDER_ID}/returns`) return json(noReturns);
        if (method === 'POST' && path === `/api/v1/store/me/orders/${ORDER_ID}/reorder`) {
          return json({ cart: emptyCart, missed: [] });
        }
        return undefined;
      });
      await show();
      await fireEvent.press(await screen.findByTestId('order-again'));
      await waitFor(() => expect(mockRouter.navigate).toHaveBeenCalledWith('/cart'));
    });

    it('shows tracking, Pay now and Request a return only as the API allows', async () => {
      calls = mockApi(({ path }) => {
        if (path === `/api/v1/store/me/orders/${ORDER_ID}`) {
          return json(
            order({
              status: 'fulfilled',
              fulfillment: {
                status: 'out_for_delivery',
                courier: 'Pathao',
                trackingNumber: 'PX-778',
                shippedAt: '2026-12-21T04:00:00.000Z',
                deliveredAt: null,
              },
              payment: {
                method: 'khalti',
                status: 'pending',
                instructions: null,
                canPayOnline: true,
              },
            }),
          );
        }
        if (path === `/api/v1/store/me/orders/${ORDER_ID}/returns`) {
          return json({ ...noReturns, blocked: null, windowEndsAt: '2027-01-05T00:00:00.000Z' });
        }
        return undefined;
      });
      await show();
      expect(await screen.findByText(/Pathao · Tracking PX-778/)).toBeOnTheScreen();
      await fireEvent.press(screen.getByRole('button', { name: 'Pay now' }));
      expect(mockRouter.push).toHaveBeenCalledWith(`/pay/${ORDER_ID}`);
      await fireEvent.press(await screen.findByTestId('request-return'));
      expect(mockRouter.push).toHaveBeenCalledWith({
        pathname: '/returns/new',
        params: { orderId: ORDER_ID },
      });
      // Fulfilled: no longer cancellable.
      expect(screen.queryByTestId('order-cancel')).toBeNull();
    });
  });
});
