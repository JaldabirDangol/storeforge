import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, Platform, Text } from 'react-native';
import { useSession, type SessionValue } from '@/state/session';
import { callsTo, customer, mockApi, renderApp, resetState, teardown } from '../security/testing';
import { ensureOrderChannel, ORDER_CHANNEL_ID } from './native';
import { PushOptIn } from './PushOptIn';
import { PushProvider } from './PushProvider';
import {
  forgetPushToken,
  pushPreference,
  pushPromptDismissed,
  unregisterPushToken,
} from './registration';
import { resetNotificationRoutingForTests, useNotificationRouting } from './routing';

jest.mock('expo-device', () => ({ isDevice: true }));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { version: '0.1.0', extra: {} }, easConfig: { projectId: 'proj-1' } },
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), navigate: jest.fn() },
  usePathname: jest.fn(() => '/'),
}));
jest.mock('expo-notifications', () => {
  const listeners = {
    token: [] as unknown[],
    response: [] as unknown[],
    received: [] as unknown[],
  };
  const subscribe = (list: unknown[]) =>
    jest.fn((listener: unknown) => {
      list.push(listener);
      return { remove: () => list.splice(list.indexOf(listener), 1) };
    });
  return {
    __listeners: listeners,
    DEFAULT_ACTION_IDENTIFIER: 'expo.modules.notifications.actions.DEFAULT',
    AndroidImportance: { HIGH: 6 },
    IosAuthorizationStatus: { PROVISIONAL: 3, EPHEMERAL: 4 },
    setNotificationHandler: jest.fn(),
    setNotificationChannelAsync: jest.fn(async () => null),
    getPermissionsAsync: jest.fn(async () => ({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    })),
    requestPermissionsAsync: jest.fn(async () => ({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    })),
    getExpoPushTokenAsync: jest.fn(async () => ({
      type: 'expo',
      data: 'ExponentPushToken[device-1]',
    })),
    addPushTokenListener: subscribe(listeners.token),
    addNotificationResponseReceivedListener: subscribe(listeners.response),
    addNotificationReceivedListener: subscribe(listeners.received),
    getLastNotificationResponseAsync: jest.fn(async () => null),
    clearLastNotificationResponseAsync: jest.fn(async () => undefined),
  };
});

type Listeners = {
  token: ((token: unknown) => void)[];
  response: ((response: unknown) => void)[];
  received: ((notification: unknown) => void)[];
};
const listeners = (Notifications as unknown as { __listeners: Listeners }).__listeners;
const mocked = Notifications as jest.Mocked<typeof Notifications>;

const TOKEN = 'ExponentPushToken[device-1]';
const PUSH_PATH = '/api/v1/store/me/push-tokens';

function response(data: Record<string, unknown>, id = 'n-1') {
  return {
    actionIdentifier: Notifications.DEFAULT_ACTION_IDENTIFIER,
    notification: { date: 0, request: { identifier: id, content: { data }, trigger: null } },
  } as unknown as Notifications.NotificationResponse;
}

let session: SessionValue;
function SessionProbe() {
  session = useSession();
  return <Text>{session.status}</Text>;
}

beforeEach(async () => {
  await resetState();
  pushPreference.resetForTests();
  pushPromptDismissed.resetForTests();
  forgetPushToken();
  resetNotificationRoutingForTests();
  mockApi();
});

afterEach(teardown);

async function signIn() {
  await waitFor(() => expect(screen.getByText('signedOut')).toBeOnTheScreen());
  await act(() => session.signIn('session-1', customer));
  await waitFor(() => expect(screen.getByText('signedIn')).toBeOnTheScreen());
}

describe('push registration', () => {
  it('registers the token only when signed in and turned on', async () => {
    await renderApp(
      <PushProvider>
        <SessionProbe />
      </PushProvider>,
    );
    await signIn();
    // Signed in, but order updates are still off: nothing registered.
    await act(async () => undefined);
    expect(callsTo(PUSH_PATH)).toHaveLength(0);

    await act(() => pushPreference.set(true));
    await waitFor(() => expect(callsTo(PUSH_PATH, 'PUT')).toHaveLength(1));
    const put = callsTo(PUSH_PATH, 'PUT')[0]!;
    expect(put.body).toEqual({ token: TOKEN, platform: Platform.OS });
    expect(put.headers.get('Authorization')).toBe('Bearer session-1');
    expect(mocked.getExpoPushTokenAsync).toHaveBeenCalledWith({ projectId: 'proj-1' });
  });

  it('does not register a signed-out shopper, even with the setting on', async () => {
    await pushPreference.set(true);
    await renderApp(
      <PushProvider>
        <SessionProbe />
      </PushProvider>,
    );
    await waitFor(() => expect(screen.getByText('signedOut')).toBeOnTheScreen());
    await act(async () => undefined);
    expect(callsTo(PUSH_PATH)).toHaveLength(0);
    // Signed out turns the setting off on this phone.
    await waitFor(() => expect(pushPreference.get()).toBe(false));
  });

  it('registers the new token when Expo issues one, and removes the old one', async () => {
    await renderApp(
      <PushProvider>
        <SessionProbe />
      </PushProvider>,
    );
    await signIn();
    await act(() => pushPreference.set(true));
    await waitFor(() => expect(callsTo(PUSH_PATH, 'PUT')).toHaveLength(1));

    mocked.getExpoPushTokenAsync.mockResolvedValue({
      type: 'expo',
      data: 'ExponentPushToken[device-2]',
    });
    await act(async () => listeners.token.forEach((l) => l({ type: 'ios', data: 'apns-2' })));
    await waitFor(() => expect(callsTo(PUSH_PATH, 'PUT')).toHaveLength(2));
    expect(callsTo(PUSH_PATH, 'PUT')[1]!.body).toEqual({
      token: 'ExponentPushToken[device-2]',
      platform: Platform.OS,
    });
    await waitFor(() => expect(callsTo(PUSH_PATH, 'DELETE')[0]?.body).toEqual({ token: TOKEN }));
    mocked.getExpoPushTokenAsync.mockResolvedValue({ type: 'expo', data: TOKEN });
  });

  it('skips registration without permission or on a simulator-like failure', async () => {
    mocked.getPermissionsAsync.mockResolvedValueOnce({
      status: 'denied',
      granted: false,
      canAskAgain: false,
    } as never);
    await renderApp(
      <PushProvider>
        <SessionProbe />
      </PushProvider>,
    );
    await signIn();
    await act(() => pushPreference.set(true));
    await act(async () => undefined);
    expect(mocked.getExpoPushTokenAsync).not.toHaveBeenCalled();
    expect(callsTo(PUSH_PATH, 'PUT')).toHaveLength(0);
  });

  it('removes the token before the logout request when signing out', async () => {
    await renderApp(
      <PushProvider>
        <SessionProbe />
      </PushProvider>,
    );
    await signIn();
    await act(() => pushPreference.set(true));
    await waitFor(() => expect(callsTo(PUSH_PATH, 'PUT')).toHaveLength(1));

    await act(() => session.signOut());
    await waitFor(() => expect(screen.getByText('signedOut')).toBeOnTheScreen());
    const deleteIndex = callsTo(PUSH_PATH, 'DELETE').length;
    expect(deleteIndex).toBe(1);
    const order = (globalThis.fetch as jest.Mock).mock.calls.map(
      ([request]: [Request]) => `${request.method} ${new URL(request.url).pathname}`,
    );
    expect(order.indexOf(`DELETE ${PUSH_PATH}`)).toBeLessThan(
      order.indexOf('POST /api/v1/store/auth/logout'),
    );
    const removal = callsTo(PUSH_PATH, 'DELETE')[0]!;
    expect(removal.body).toEqual({ token: TOKEN });
    expect(removal.headers.get('Authorization')).toBe('Bearer session-1');
    await waitFor(() => expect(pushPreference.get()).toBe(false));
  });

  it('unregisterPushToken() calls DELETE with the token (account deletion)', async () => {
    await renderApp(
      <PushProvider>
        <SessionProbe />
      </PushProvider>,
    );
    await signIn();
    await act(() => pushPreference.set(true));
    await waitFor(() => expect(callsTo(PUSH_PATH, 'PUT')).toHaveLength(1));

    await expect(unregisterPushToken()).resolves.toBe(true);
    expect(callsTo(PUSH_PATH, 'DELETE')).toHaveLength(1);
    expect(callsTo(PUSH_PATH, 'DELETE')[0]!.body).toEqual({ token: TOKEN });
  });

  it('reports a failed removal (offline)', async () => {
    mockApi((call) =>
      call.path === PUSH_PATH && call.method === 'DELETE'
        ? (() => {
            throw new TypeError('Network request failed');
          })()
        : undefined,
    );
    await renderApp(
      <PushProvider>
        <SessionProbe />
      </PushProvider>,
    );
    await signIn();
    await act(() => pushPreference.set(true));
    await waitFor(() => expect(callsTo(PUSH_PATH, 'PUT')).toHaveLength(1));
    await expect(unregisterPushToken()).resolves.toBe(false);
  });
});

describe('notifications while the app runs', () => {
  it('shows foreground notifications as a banner', async () => {
    await renderApp(
      <PushProvider>
        <SessionProbe />
      </PushProvider>,
    );
    const handler = mocked.setNotificationHandler.mock.calls[0]![0]!;
    await expect(
      handler.handleNotification({} as Notifications.Notification),
    ).resolves.toMatchObject({ shouldShowBanner: true, shouldShowList: true });
  });

  it('creates the Android "Order updates" channel', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await ensureOrderChannel();
    expect(mocked.setNotificationChannelAsync).toHaveBeenCalledWith(
      ORDER_CHANNEL_ID,
      expect.objectContaining({ name: 'Order updates' }),
    );
    jest.restoreAllMocks();
  });

  it('opens the order when a notification is tapped', async () => {
    await renderApp(
      <PushProvider>
        <SessionProbe />
      </PushProvider>,
    );
    await waitFor(() => expect(screen.getByText('signedOut')).toBeOnTheScreen());
    await act(async () => listeners.response.forEach((l) => l(response({ orderId: 'o-42' }))));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/orders/o-42'));

    // The same response again (a remount) does not open it twice; one without an order is ignored.
    await act(async () => listeners.response.forEach((l) => l(response({ orderId: 'o-42' }))));
    await act(async () => listeners.response.forEach((l) => l(response({ promo: 'x' }, 'n-2'))));
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  it('opens the order a cold start came from', async () => {
    mocked.getLastNotificationResponseAsync.mockResolvedValueOnce(
      response({ orderId: 'o-7' }, 'cold-1'),
    );
    await renderApp(
      <PushProvider>
        <SessionProbe />
      </PushProvider>,
    );
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/orders/o-7'));
    expect(mocked.clearLastNotificationResponseAsync).toHaveBeenCalled();
  });

  it('waits for the lock to be passed before opening the order', async () => {
    mocked.getLastNotificationResponseAsync.mockResolvedValueOnce(
      response({ orderId: 'o-9' }, 'cold-2'),
    );
    let unblock = () => undefined as void;
    function Routed() {
      const [blocked, setBlocked] = useState(true);
      unblock = () => setBlocked(false);
      useNotificationRouting({ blocked });
      return <SessionProbe />;
    }
    await renderApp(<Routed />);
    await waitFor(() => expect(screen.getByText('signedOut')).toBeOnTheScreen());
    await act(async () => undefined);
    expect(router.push).not.toHaveBeenCalled();
    await act(async () => unblock());
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/orders/o-9'));
  });
});

describe('PushOptIn', () => {
  async function renderOptIn() {
    await renderApp(
      <PushProvider>
        <SessionProbe />
        <PushOptIn />
      </PushProvider>,
    );
    await signIn();
  }

  it('is hidden when signed out', async () => {
    await renderApp(
      <PushProvider>
        <SessionProbe />
        <PushOptIn />
      </PushProvider>,
    );
    await waitFor(() => expect(screen.getByText('signedOut')).toBeOnTheScreen());
    expect(screen.queryByTestId('push-opt-in')).toBeNull();
  });

  it('asks the phone on Allow, then registers', async () => {
    let granted = false;
    const state = () =>
      (granted
        ? { status: 'granted', granted: true, canAskAgain: true }
        : { status: 'undetermined', granted: false, canAskAgain: true }) as never;
    mocked.getPermissionsAsync.mockImplementation(async () => state());
    mocked.requestPermissionsAsync.mockImplementationOnce(async () => {
      granted = true;
      return state();
    });
    await renderOptIn();
    expect(await screen.findByText('Get order updates')).toBeOnTheScreen();
    expect(mocked.requestPermissionsAsync).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Allow notifications' }));
    await waitFor(() => expect(callsTo(PUSH_PATH, 'PUT')).toHaveLength(1));
    expect(mocked.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(pushPreference.get()).toBe(true);
    await waitFor(() => expect(screen.queryByTestId('push-opt-in')).toBeNull());
  });

  it('remembers "Not now"', async () => {
    mocked.getPermissionsAsync.mockResolvedValue({
      status: 'undetermined',
      granted: false,
      canAskAgain: true,
    } as never);
    await renderOptIn();
    await fireEvent.press(await screen.findByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByTestId('push-opt-in')).toBeNull());
    expect(pushPromptDismissed.get()).toBe(true);
    expect(mocked.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('links to the phone settings when notifications are blocked', async () => {
    mocked.getPermissionsAsync.mockResolvedValue({
      status: 'denied',
      granted: false,
      canAskAgain: false,
    } as never);
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    await renderOptIn();
    expect(await screen.findByText('Notifications are off')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Open phone settings' }));
    expect(openSettings).toHaveBeenCalled();
  });

  afterEach(() => {
    mocked.getPermissionsAsync.mockResolvedValue({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    } as never);
  });
});
