import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import type { StoreOrder } from '@/api';
import { tokens } from '@/state/token-store';
import { ConfirmationScreen } from './ConfirmationScreen';
import { guestOrders } from './guest-orders';
import { cleanupApp, json, mockApi, orderOf, renderInApp, resetPurchaseTest } from './testing';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn(), back: jest.fn() },
  useLocalSearchParams: jest.fn(),
}));

const ORDER = '7a1b2c3d-0000-4000-8000-0000000000f1';

function orderApi(answer: () => StoreOrder) {
  return mockApi((call) => {
    if (call.path === `/api/v1/store/orders/${ORDER}`) return json(answer());
    if (call.path === `/api/v1/store/me/orders/${ORDER}`) return json(answer());
    return undefined;
  });
}

beforeEach(async () => {
  resetPurchaseTest();
  guestOrders.resetForTests();
  await guestOrders.add({
    orderId: ORDER,
    number: 1042,
    accessToken: 'order-token',
    placedAt: new Date().toISOString(),
  });
  (useLocalSearchParams as jest.Mock).mockReturnValue({ orderId: ORDER });
});

afterEach(cleanupApp);

describe('ConfirmationScreen', () => {
  it('opens a guest order with its kept token and says to pay on delivery', async () => {
    const calls = orderApi(() => orderOf());
    await renderInApp(<ConfirmationScreen />);
    expect(await screen.findByText('Order #1042 placed')).toBeOnTheScreen();
    expect(screen.getByText('Pay on delivery')).toBeOnTheScreen();
    expect(screen.getByText('Pay Rs 2,550 in cash when your order arrives.')).toBeOnTheScreen();
    expect(screen.getByLabelText('Total: Rs 2,550')).toBeOnTheScreen();
    const view = calls.find((c) => c.path === `/api/v1/store/orders/${ORDER}`)!;
    expect(view.headers.get('x-order-token')).toBe('order-token');

    await fireEvent.press(screen.getByRole('button', { name: 'View order' }));
    expect(router.push).toHaveBeenCalledWith(`/orders/${ORDER}?token=order-token`);
    await fireEvent.press(screen.getByRole('button', { name: 'Continue shopping' }));
    expect(router.dismissTo).toHaveBeenCalledWith('/');
  });

  it("shows the store's bank transfer instructions", async () => {
    orderApi(() =>
      orderOf({
        payment: {
          method: 'bank_transfer',
          status: 'pending',
          instructions: 'Himal Bank, account 0012 3456',
          canPayOnline: false,
        },
      }),
    );
    await renderInApp(<ConfirmationScreen />);
    expect(await screen.findByText('Pay by bank transfer')).toBeOnTheScreen();
    expect(screen.getByText('Himal Bank, account 0012 3456')).toBeOnTheScreen();
    expect(
      screen.getByText('Transfer Rs 2,550 and quote order #1042 with your payment.'),
    ).toBeOnTheScreen();
  });

  it('after a failed payment offers to try again on the pay screen', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ orderId: ORDER, payment: 'failed' });
    orderApi(() =>
      orderOf({
        payment: { method: 'khalti', status: 'pending', instructions: null, canPayOnline: true },
      }),
    );
    await renderInApp(<ConfirmationScreen />);
    expect(await screen.findByText('Your payment did not go through')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(router.replace).toHaveBeenCalledWith(`/pay/${ORDER}?token=order-token`);
  });

  it('keeps checking a pending payment until the API says it is paid', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ orderId: ORDER, payment: 'pending' });
    let reads = 0;
    orderApi(() => {
      reads += 1;
      return orderOf({
        payment: {
          method: 'esewa',
          status: reads >= 2 ? 'paid' : 'pending',
          instructions: null,
          canPayOnline: reads < 2,
        },
      });
    });
    await renderInApp(<ConfirmationScreen />);
    expect(await screen.findByText('We are still checking your payment')).toBeOnTheScreen();
    await waitFor(() => expect(screen.getByText('Payment received')).toBeOnTheScreen(), {
      timeout: 6000,
    });
    expect(screen.getByText('Rs 2,550 paid with eSewa.')).toBeOnTheScreen();
  }, 10_000);

  it('signed in without a token reads the order from the account', async () => {
    await guestOrders.remove(ORDER);
    await act(() => tokens.setSession('session-1'));
    const calls = orderApi(() => orderOf());
    await renderInApp(<ConfirmationScreen />);
    expect(await screen.findByText('Order #1042 placed')).toBeOnTheScreen();
    const view = calls.find((c) => c.path === `/api/v1/store/me/orders/${ORDER}`)!;
    expect(view.headers.get('Authorization')).toBe('Bearer session-1');
    await fireEvent.press(screen.getByRole('button', { name: 'View order' }));
    expect(router.push).toHaveBeenCalledWith(`/orders/${ORDER}`);
  });

  it('says so when a guest order cannot be opened on this device', async () => {
    await guestOrders.remove(ORDER);
    orderApi(() => orderOf());
    await renderInApp(<ConfirmationScreen />);
    expect(await screen.findByText('This order could not be opened')).toBeOnTheScreen();
  });
});
