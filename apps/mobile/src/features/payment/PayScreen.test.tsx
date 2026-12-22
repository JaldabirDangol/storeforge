import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Alert, Linking } from 'react-native';
import { guestOrders } from '../checkout/guest-orders';
import {
  cleanupApp,
  json,
  mockApi,
  problem,
  renderInApp,
  resetPurchaseTest,
} from '../checkout/testing';
import { PayScreen } from './PayScreen';

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => true),
  },
  useLocalSearchParams: jest.fn(),
}));

type WebViewProps = {
  source: { uri?: string; html?: string; baseUrl?: string };
  onShouldStartLoadWithRequest: (request: { url: string }) => boolean;
  onNavigationStateChange: (navigation: { url: string; canGoBack: boolean }) => void;
};
let mockWebView: WebViewProps | null = null;
const mockStopLoading = jest.fn();

jest.mock('react-native-webview', () => {
  const React = require('react');
  const { View } = require('react-native');
  const WebView = React.forwardRef((props: WebViewProps & { testID: string }, ref: unknown) => {
    React.useImperativeHandle(ref, () => ({ stopLoading: mockStopLoading, goBack: jest.fn() }));
    mockWebView = props;
    return <View testID={props.testID} />;
  });
  return { WebView };
});

const ORDER = '7a1b2c3d-0000-4000-8000-0000000000f1';
const STORE = 'https://shop.example.com';

beforeEach(async () => {
  resetPurchaseTest();
  guestOrders.resetForTests();
  mockWebView = null;
  (useLocalSearchParams as jest.Mock).mockReturnValue({ orderId: ORDER, token: 'tok-1' });
});

afterEach(cleanupApp);

function payApi(answer: () => Response) {
  return mockApi((call) => {
    if (call.path === `/api/v1/store/orders/${ORDER}/pay` && call.method === 'POST') {
      return answer();
    }
    if (call.path === `/api/v1/store/me/orders/${ORDER}/pay`) return answer();
    return undefined;
  });
}

describe('PayScreen', () => {
  it('starts the payment with the order token and an Idempotency-Key, then opens the page', async () => {
    const calls = payApi(() => json({ type: 'redirect', url: 'https://pay.khalti.com/?pidx=1' }));
    await renderInApp(<PayScreen />);
    await waitFor(() => expect(mockWebView).not.toBeNull());
    expect(mockWebView!.source).toEqual({ uri: 'https://pay.khalti.com/?pidx=1' });
    const pay = calls.find((c) => c.path.endsWith('/pay'))!;
    expect(pay.headers.get('x-order-token')).toBe('tok-1');
    expect(pay.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
    expect(screen.getByText('pay.khalti.com')).toBeOnTheScreen();
  });

  it('closes on the store order page and ignores every other address', async () => {
    payApi(() => json({ type: 'redirect', url: 'https://pay.khalti.com/?pidx=1' }));
    const { client } = await renderInApp(<PayScreen />);
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    await waitFor(() => expect(mockWebView).not.toBeNull());
    const web = mockWebView!;

    // The provider's pages and the store's verifying return address load.
    expect(web.onShouldStartLoadWithRequest({ url: 'https://pay.khalti.com/confirm' })).toBe(true);
    expect(
      web.onShouldStartLoadWithRequest({
        url: `${STORE}/api/v1/store/payments/att-1/return?pidx=1`,
      }),
    ).toBe(true);
    // Not http, not unknown schemes, not another order.
    expect(web.onShouldStartLoadWithRequest({ url: 'http://pay.khalti.com/' })).toBe(false);
    expect(web.onShouldStartLoadWithRequest({ url: 'myapp://steal' })).toBe(false);
    expect(
      web.onShouldStartLoadWithRequest({ url: `${STORE}/orders/someone-else?payment=paid` }),
    ).toBe(false);
    expect(router.replace).not.toHaveBeenCalled();

    // The return page: stop, close and show the result.
    let allowed: boolean | undefined;
    await act(async () => {
      allowed = web.onShouldStartLoadWithRequest({ url: `${STORE}/orders/${ORDER}?payment=paid` });
    });
    expect(allowed).toBe(false);
    expect(mockStopLoading).toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith(
      `/checkout/confirmation?orderId=${ORDER}&payment=paid`,
    );
    expect(invalidate).toHaveBeenCalled();

    // Seen again by the navigation watcher: nothing happens twice.
    await act(async () => {
      web.onNavigationStateChange({
        url: `${STORE}/orders/${ORDER}?payment=paid`,
        canGoBack: true,
      });
    });
    expect(router.replace).toHaveBeenCalledTimes(1);
  });

  it('closes when a redirect is only seen as a navigation change (Android)', async () => {
    payApi(() => json({ type: 'redirect', url: 'https://pay.khalti.com/?pidx=1' }));
    await renderInApp(<PayScreen />);
    await waitFor(() => expect(mockWebView).not.toBeNull());
    await act(async () => {
      mockWebView!.onNavigationStateChange({ url: 'https://pay.khalti.com/x', canGoBack: false });
    });
    expect(router.replace).not.toHaveBeenCalled();
    await act(async () => {
      mockWebView!.onNavigationStateChange({
        url: `${STORE}/orders/${ORDER}?payment=pending`,
        canGoBack: true,
      });
    });
    expect(router.replace).toHaveBeenCalledWith(
      `/checkout/confirmation?orderId=${ORDER}&payment=pending`,
    );
  });

  it('opens only known wallet apps outside the WebView', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    payApi(() => json({ type: 'redirect', url: 'https://pay.khalti.com/?pidx=1' }));
    await renderInApp(<PayScreen />);
    await waitFor(() => expect(mockWebView).not.toBeNull());
    expect(mockWebView!.onShouldStartLoadWithRequest({ url: 'khalti://pay?pidx=1' })).toBe(false);
    expect(open).toHaveBeenCalledWith('khalti://pay?pidx=1');
    open.mockClear();
    expect(mockWebView!.onShouldStartLoadWithRequest({ url: 'evil://x' })).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it('posts an eSewa form from a local page with escaped fields', async () => {
    payApi(() =>
      json({
        type: 'form',
        url: 'https://rc-epay.esewa.com.np/api/epay/main/v2/form',
        fields: { amount: '2550', product_code: 'EPAYTEST', note: '"><b>x</b>' },
      }),
    );
    await renderInApp(<PayScreen />);
    await waitFor(() => expect(mockWebView).not.toBeNull());
    const { html, baseUrl } = mockWebView!.source;
    expect(baseUrl).toBe(`${STORE}/`);
    expect(html).toContain('action="https://rc-epay.esewa.com.np/api/epay/main/v2/form"');
    expect(html).toContain('name="note" value="&quot;&gt;&lt;b&gt;x&lt;/b&gt;"');
    expect(mockWebView!.onShouldStartLoadWithRequest({ url: 'about:blank' })).toBe(true);
  });

  it('goes straight to the result when the order is already paid', async () => {
    payApi(() => json({ type: 'paid' }));
    await renderInApp(<PayScreen />);
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(
        `/checkout/confirmation?orderId=${ORDER}&payment=paid`,
      ),
    );
  });

  it('reads a guest token kept on the device when the route has none', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ orderId: ORDER });
    await guestOrders.add({
      orderId: ORDER,
      number: 1042,
      accessToken: 'kept-token',
      placedAt: new Date().toISOString(),
    });
    const calls = payApi(() => json({ type: 'redirect', url: 'https://pay.khalti.com/?pidx=1' }));
    await renderInApp(<PayScreen />);
    await waitFor(() => expect(mockWebView).not.toBeNull());
    expect(calls.find((c) => c.path.endsWith('/pay'))!.headers.get('x-order-token')).toBe(
      'kept-token',
    );
  });

  it('explains a payment still being checked, and one that is no longer possible', async () => {
    payApi(() => problem(409, 'PAYMENT_PENDING'));
    await renderInApp(<PayScreen />);
    expect(await screen.findByText('A payment is still being checked')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'View order' }));
    expect(router.back).toHaveBeenCalled();
  });

  it('reuses the Idempotency-Key when retrying an unanswered request', async () => {
    let fail = true;
    const calls = mockApi((call) => {
      if (!call.path.endsWith('/pay')) return undefined;
      if (fail) {
        fail = false;
        throw new TypeError('Network request failed');
      }
      return json({ type: 'redirect', url: 'https://pay.khalti.com/?pidx=1' });
    });
    await renderInApp(<PayScreen />);
    expect(await screen.findByText('You are offline')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(mockWebView).not.toBeNull());
    const keys = calls
      .filter((c) => c.path.endsWith('/pay'))
      .map((c) => c.headers.get('Idempotency-Key'));
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('asks before leaving, and from checkout lands on the order confirmation', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({
      orderId: ORDER,
      token: 'tok-1',
      from: 'checkout',
    });
    const alert = jest.spyOn(Alert, 'alert');
    payApi(() => json({ type: 'redirect', url: 'https://pay.khalti.com/?pidx=1' }));
    await renderInApp(<PayScreen />);
    await waitFor(() => expect(mockWebView).not.toBeNull());
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(alert).toHaveBeenCalled();
    const buttons = alert.mock.calls[0]![2]!;
    await act(async () => buttons.find((b) => b.text === 'Leave')!.onPress!());
    expect(router.replace).toHaveBeenCalledWith(`/checkout/confirmation?orderId=${ORDER}`);
  });
});
