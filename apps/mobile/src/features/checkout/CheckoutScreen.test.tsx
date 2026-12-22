import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { CheckoutQuoteRequest } from '@/api';
import { tokens } from '@/state/token-store';
import { CheckoutScreen } from './CheckoutScreen';
import { guestOrders } from './guest-orders';
import {
  cleanupApp,
  json,
  line,
  mockApi,
  NPR,
  problem,
  quoteOf,
  renderInApp,
  resetPurchaseTest,
  type Call,
} from './testing';

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    dismissTo: jest.fn(),
    canGoBack: jest.fn(() => true),
  },
}));

const RATE = '5f0c1a2b-0000-4000-8000-0000000000b1';
const ORDER = '7a1b2c3d-0000-4000-8000-0000000000f1';

/** The quote as the server would answer it: options for Kathmandu, a code, a total. */
let deliveryPrice = 15_000;
let offers = false;
let loyaltyOn = false;
function quoteFor(body: CheckoutQuoteRequest, signedIn = false) {
  const options =
    body.province && body.district
      ? [
          {
            rateId: RATE,
            zoneName: 'Kathmandu valley',
            rateName: 'Standard',
            price: NPR(deliveryPrice),
          },
        ]
      : [];
  const delivery = body.rateId === RATE && options.length > 0 ? NPR(deliveryPrice) : null;
  const discount = body.discountCode === 'SAVE10' ? { code: 'SAVE10', amount: NPR(24_000) } : null;
  const redeemed = Math.min(body.redeemPoints ?? 0, 500);
  const referral = body.referralCode
    ? {
        code: body.referralCode,
        refused: body.referralCode === 'OWNCODE1' ? ('own_code' as const) : null,
      }
    : null;
  return quoteOf({
    ...(loyaltyOn
      ? {
          loyalty: {
            balance: 800,
            maxPoints: 500,
            points: redeemed,
            amount: NPR(redeemed * 10),
            earnPoints: 24,
          },
        }
      : {}),
    ...(referral ? { referral } : {}),
    ...(offers
      ? {
          discounts: [
            { kind: 'product_discount', name: 'Festival 10% off', amount: NPR(24_000) },
            ...(delivery
              ? [{ kind: 'free_shipping', name: 'Free delivery', amount: NPR(deliveryPrice) }]
              : []),
          ],
          freeShipping: true,
        }
      : {}),
    deliveryOptions: options,
    delivery,
    discount,
    discountError: body.discountCode && !discount ? 'expired' : null,
    total: offers
      ? NPR(240_000 - 24_000)
      : NPR(240_000 - (discount?.amount.amount ?? 0) - redeemed * 10 + (delivery?.amount ?? 0)),
    signedIn,
    accountEmail: signedIn ? 'sita@example.com' : null,
  });
}

type PlaceAnswer = (call: Call) => Response;
let placeAnswer: PlaceAnswer;

function checkoutApi(extra?: (call: Call) => Response | undefined) {
  return mockApi(
    (call) => extra?.(call),
    (call) => {
      if (call.path === '/api/v1/store/checkout/quote') {
        return json(quoteFor(call.body as CheckoutQuoteRequest, Boolean(tokens.session())));
      }
      if (call.path === '/api/v1/store/checkout') return placeAnswer(call);
      if (call.path === '/api/v1/store/cart')
        return json({
          lines: [],
          itemCount: 0,
          subtotal: NPR(0),
          discounts: [],
          freeShipping: false,
          total: NPR(0),
          readyForCheckout: false,
          expiresAt: null,
        });
      return undefined;
    },
  );
}

async function fillGuestForm() {
  await fireEvent.changeText(screen.getByLabelText('Email'), 'sita@example.com');
  await fireEvent.changeText(screen.getByLabelText('Full name'), 'Sita Sharma');
  await fireEvent.changeText(screen.getByLabelText('Phone'), '9812345678');
  await fireEvent.press(screen.getByRole('button', { name: 'Province: Choose a province' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Bagmati' }));
  const district = screen.getByLabelText('District');
  await fireEvent.changeText(district, 'Kathmandu');
  await fireEvent(district, 'blur');
  await fireEvent.changeText(screen.getByLabelText('Municipality'), 'Kathmandu Metropolitan City');
  await fireEvent.changeText(screen.getByLabelText('Street, ward or area'), 'Ward 4, Baluwatar');
}

const quotes = (calls: Call[]) =>
  calls.filter((c) => c.path === '/api/v1/store/checkout/quote').map((c) => c.body);
const places = (calls: Call[]) => calls.filter((c) => c.path === '/api/v1/store/checkout');

beforeEach(() => {
  resetPurchaseTest();
  guestOrders.resetForTests();
  deliveryPrice = 15_000;
  offers = false;
  loyaltyOn = false;
  placeAnswer = () => json({ orderId: ORDER, number: 1042, accessToken: 'order-token' }, 201);
});

afterEach(cleanupApp);

describe('CheckoutScreen', () => {
  it('quotes with the province and district, picks the offered rate and shows the totals', async () => {
    const calls = checkoutApi();
    await renderInApp(<CheckoutScreen />);
    expect(
      await screen.findByText('Enter your province and district to see delivery options.'),
    ).toBeOnTheScreen();
    await fillGuestForm();

    expect(
      await screen.findByRole('radio', { name: 'Standard, Kathmandu valley' }),
    ).toBeOnTheScreen();
    await waitFor(() =>
      expect(quotes(calls)).toContainEqual({
        province: 'Bagmati',
        district: 'Kathmandu',
        rateId: RATE,
      }),
    );
    expect(quotes(calls)[0]).toEqual({});
    expect(await screen.findByLabelText('Delivery: Rs 150')).toBeOnTheScreen();
    expect(screen.getByLabelText('Total: Rs 2,550')).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Standard, Kathmandu valley' })).toBeChecked();
  });

  it('places the order with an Idempotency-Key and the quote total, then opens the confirmation', async () => {
    const calls = checkoutApi();
    await renderInApp(<CheckoutScreen />);
    await screen.findByLabelText('Full name');
    await fillGuestForm();
    await screen.findByLabelText('Total: Rs 2,550');
    await fireEvent.press(screen.getByRole('radio', { name: /Cash on delivery/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Place order' }));

    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    const [placed] = places(calls);
    expect(placed!.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
    expect(placed!.body).toEqual({
      email: 'sita@example.com',
      name: 'Sita Sharma',
      phone: '9812345678',
      province: 'Bagmati',
      district: 'Kathmandu',
      municipality: 'Kathmandu Metropolitan City',
      street: 'Ward 4, Baluwatar',
      rateId: RATE,
      paymentMethod: 'cod',
      expectedTotal: 255_000,
    });
    expect(router.replace).toHaveBeenCalledWith(`/checkout/confirmation?orderId=${ORDER}`);
    // The guest's order can be opened again from this device.
    expect(await guestOrders.get(ORDER)).toMatchObject({
      number: 1042,
      accessToken: 'order-token',
    });
  });

  it('goes to the pay screen for an online method, with the guest token', async () => {
    checkoutApi();
    await renderInApp(<CheckoutScreen />);
    await screen.findByLabelText('Full name');
    await fillGuestForm();
    await screen.findByLabelText('Total: Rs 2,550');
    await fireEvent.press(screen.getByRole('radio', { name: /^Khalti/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Place order and pay' }));
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(`/pay/${ORDER}?token=order-token&from=checkout`),
    );
  });

  it('retries an unanswered order with the same Idempotency-Key', async () => {
    let first = true;
    placeAnswer = () => {
      if (first) {
        first = false;
        throw new TypeError('Network request failed');
      }
      return json({ orderId: ORDER, number: 1042, accessToken: 'order-token' }, 201);
    };
    const calls = checkoutApi();
    await renderInApp(<CheckoutScreen />);
    await screen.findByLabelText('Full name');
    await fillGuestForm();
    await screen.findByLabelText('Total: Rs 2,550');
    await fireEvent.press(screen.getByRole('button', { name: 'Place order' }));
    expect(await screen.findByText(/No connection\. Tap Place order again/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Place order' }));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    const keys = places(calls).map((c) => c.headers.get('Idempotency-Key'));
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('on PRICE_CHANGED fetches the quote again, says so, and sends the new total with a new key', async () => {
    let refuse = true;
    placeAnswer = () => {
      if (refuse) {
        refuse = false;
        deliveryPrice = 20_000;
        return problem(409, 'PRICE_CHANGED');
      }
      return json({ orderId: ORDER, number: 1042, accessToken: 'order-token' }, 201);
    };
    const calls = checkoutApi();
    await renderInApp(<CheckoutScreen />);
    await screen.findByLabelText('Full name');
    await fillGuestForm();
    await screen.findByLabelText('Total: Rs 2,550');
    await fireEvent.press(screen.getByRole('button', { name: 'Place order' }));

    expect(await screen.findByText('The total changed')).toBeOnTheScreen();
    expect(screen.getByText(/The total is now Rs 2,600 \(it was Rs 2,550\)/)).toBeOnTheScreen();
    expect(screen.getByLabelText('Total: Rs 2,600')).toBeOnTheScreen();
    expect(router.replace).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Place order' }));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    const [before, after] = places(calls);
    expect((before!.body as { expectedTotal: number }).expectedTotal).toBe(255_000);
    expect((after!.body as { expectedTotal: number }).expectedTotal).toBe(260_000);
    expect(after!.headers.get('Idempotency-Key')).not.toBe(before!.headers.get('Idempotency-Key'));
  });

  it('marks missing fields before sending anything', async () => {
    const calls = checkoutApi();
    await renderInApp(<CheckoutScreen />);
    await screen.findByLabelText('Full name');
    await fireEvent.press(screen.getByRole('button', { name: 'Place order' }));
    expect(
      await screen.findByText('Enter your email address for order updates.'),
    ).toBeOnTheScreen();
    expect(screen.getByText('Choose a province.')).toBeOnTheScreen();
    expect(screen.getByText('Choose a delivery option for your address.')).toBeOnTheScreen();
    expect(places(calls)).toHaveLength(0);
  });

  it('shows the API field errors next to the fields', async () => {
    placeAnswer = () =>
      problem(422, 'VALIDATION_FAILED', { errors: [{ path: 'phone', code: 'invalid_format' }] });
    checkoutApi();
    await renderInApp(<CheckoutScreen />);
    await screen.findByLabelText('Full name');
    await fillGuestForm();
    await screen.findByLabelText('Total: Rs 2,550');
    await fireEvent.press(screen.getByRole('button', { name: 'Place order' }));
    expect(
      await screen.findByText('Some details need a look. Check the marked fields.'),
    ).toBeOnTheScreen();
    expect(
      screen.getByText('Enter a phone number with digits only, like 9812345678.'),
    ).toBeOnTheScreen();
  });

  it('sends a discount code to the quote and explains a refusal in plain words', async () => {
    const calls = checkoutApi();
    await renderInApp(<CheckoutScreen />);
    await screen.findByLabelText('Full name');
    await fireEvent.changeText(screen.getByLabelText('Code'), 'OLDCODE');
    await fireEvent.press(screen.getByRole('button', { name: 'Apply discount code' }));
    expect(await screen.findByText('That code has expired.')).toBeOnTheScreen();
    expect(quotes(calls)).toContainEqual({ discountCode: 'OLDCODE' });

    await fireEvent.changeText(screen.getByLabelText('Code'), 'SAVE10');
    await fireEvent.press(screen.getByRole('button', { name: 'Apply discount code' }));
    expect(await screen.findByText('Code SAVE10 applied')).toBeOnTheScreen();
    expect(screen.getByLabelText('Discount (SAVE10): −Rs 240')).toBeOnTheScreen();
    expect(screen.getByLabelText('Total: Rs 2,160')).toBeOnTheScreen();
  });

  it('lists every offer and free delivery from the quote, with the new total', async () => {
    offers = true;
    checkoutApi();
    await renderInApp(<CheckoutScreen />);
    await screen.findByLabelText('Full name');
    await fillGuestForm();
    expect(await screen.findByLabelText('Festival 10% off: \u2212Rs 240')).toBeOnTheScreen();
    expect(await screen.findByLabelText('Delivery (Free delivery): Free')).toBeOnTheScreen();
    expect(screen.getByLabelText('Total: Rs 2,160')).toBeOnTheScreen();
  });

  it('uses loyalty points when asked and sends them with the order', async () => {
    loyaltyOn = true;
    const calls = checkoutApi();
    await renderInApp(<CheckoutScreen />);
    await screen.findByLabelText('Full name');
    expect(await screen.findByText(/You have 800 points/)).toBeOnTheScreen();
    expect(screen.getByText('Use up to 500 points')).toBeOnTheScreen();
    await fireEvent(screen.getByLabelText('Use loyalty points'), 'valueChange', true);
    await waitFor(() => expect(quotes(calls)).toContainEqual({ redeemPoints: 500 }));
    expect(await screen.findByText(/Using 500 points/)).toBeOnTheScreen();

    await fillGuestForm();
    await fireEvent.press(await screen.findByRole('button', { name: /Place order/ }));
    await waitFor(() => expect(places(calls)).toHaveLength(1));
    expect(places(calls)[0]!.body).toMatchObject({ redeemPoints: 500 });
  });

  it('sends a referral code to the quote, explains a refusal and sends only an accepted one', async () => {
    const calls = checkoutApi();
    await renderInApp(<CheckoutScreen />);
    await screen.findByLabelText('Full name');
    await fireEvent.changeText(screen.getByLabelText("Friend's code"), 'OWNCODE1');
    await fireEvent.press(screen.getByRole('button', { name: 'Apply referral code' }));
    expect(await screen.findByText('You cannot use your own referral code.')).toBeOnTheScreen();
    expect(quotes(calls)).toContainEqual({ referralCode: 'OWNCODE1' });

    await fireEvent.changeText(screen.getByLabelText("Friend's code"), 'FRIEND12');
    await fireEvent.press(screen.getByRole('button', { name: 'Apply referral code' }));
    expect(await screen.findByText('Referral code FRIEND12 applied')).toBeOnTheScreen();

    await fillGuestForm();
    await fireEvent.press(await screen.findByRole('button', { name: /Place order/ }));
    await waitFor(() => expect(places(calls)).toHaveLength(1));
    expect(places(calls)[0]!.body).toMatchObject({ referralCode: 'FRIEND12' });
  });

  it('offers sign-in but lets a guest check out, and sends the bag when it needs attention', async () => {
    checkoutApi((call) =>
      call.path === '/api/v1/store/checkout/quote'
        ? json(
            quoteOf({
              readyForCheckout: false,
              lines: [line({ status: 'out_of_stock', availableQuantity: 0 })],
            }),
          )
        : undefined,
    );
    await renderInApp(<CheckoutScreen />);
    expect(await screen.findByText('Some items in your bag need attention')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Review your bag' }));
    expect(router.dismissTo).toHaveBeenCalledWith('/cart');
  });

  it('signed in: preselects the default saved address and uses the account email', async () => {
    await act(() => tokens.setSession('session-1'));
    const calls = checkoutApi((call) => {
      if (call.path === '/api/v1/store/me') {
        return json({
          id: '9b2f3c1e-7a4d-4e5f-8a6b-1c2d3e4f5a6b',
          email: 'sita@example.com',
          name: 'Sita Sharma',
          phone: null,
          signInPhone: null,
          smsOrderUpdates: false,
          createdAt: '2026-12-01T00:00:00.000Z',
        });
      }
      if (call.path === '/api/v1/store/me/addresses') {
        return json({
          data: [
            {
              id: 'a1',
              name: 'Sita Sharma',
              phone: '9812345678',
              province: 'Bagmati',
              district: 'Kathmandu',
              municipality: 'Kathmandu Metropolitan City',
              street: 'Ward 4, Baluwatar',
              landmark: null,
              isDefault: true,
            },
          ],
        });
      }
      return undefined;
    });
    await renderInApp(<CheckoutScreen />);
    expect(await screen.findByText(/sita@example\.com/)).toBeOnTheScreen();
    expect(await screen.findByTestId('checkout-selected-address')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Sign in for faster checkout' })).toBeNull();
    await screen.findByLabelText('Total: Rs 2,550');
    await fireEvent.press(screen.getByRole('button', { name: 'Place order' }));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    const [placed] = places(calls);
    expect(placed!.headers.get('Authorization')).toBe('Bearer session-1');
    expect(placed!.body).toMatchObject({
      email: 'sita@example.com',
      district: 'Kathmandu',
      rateId: RATE,
    });
    // A signed-in order is not kept as a guest order.
    expect(await guestOrders.get(ORDER)).toBeNull();
  });

  it('guest: the sign-in offer opens the sign-in screen', async () => {
    checkoutApi();
    await renderInApp(<CheckoutScreen />);
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Sign in for faster checkout' }),
    );
    expect(router.push).toHaveBeenCalledWith('/sign-in');
  });
});
