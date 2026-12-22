import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { router } from 'expo-router';
import SettingsScreen from '../../../app/account/settings';
import { PushProvider } from '@/features/push/PushProvider';
import { forgetPushToken, pushPreference } from '@/features/push/registration';
import { tokens } from '@/state/token-store';
import { SecurityGate, biometricPreference } from './SecurityGate';
import { callsTo, mockApi, renderApp, resetState, teardown } from './testing';

jest.mock('expo-device', () => ({ isDevice: true }));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { version: '0.1.0', extra: {} }, easConfig: { projectId: 'proj-1' } },
}));
jest.mock('expo-notifications', () => {
  const subscription = () => jest.fn(() => ({ remove: jest.fn() }));
  return {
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
    requestPermissionsAsync: jest.fn(),
    getExpoPushTokenAsync: jest.fn(async () => ({ type: 'expo', data: 'ExponentPushToken[d-1]' })),
    addPushTokenListener: subscription(),
    addNotificationResponseReceivedListener: subscription(),
    addNotificationReceivedListener: subscription(),
    getLastNotificationResponseAsync: jest.fn(async () => null),
    clearLastNotificationResponseAsync: jest.fn(async () => undefined),
  };
});
jest.mock('expo-local-authentication', () => ({
  AuthenticationType: { FINGERPRINT: 1, FACIAL_RECOGNITION: 2, IRIS: 3 },
  hasHardwareAsync: jest.fn(async () => true),
  isEnrolledAsync: jest.fn(async () => true),
  supportedAuthenticationTypesAsync: jest.fn(async () => [2]),
  authenticateAsync: jest.fn(async () => ({ success: true })),
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), navigate: jest.fn() },
  usePathname: jest.fn(() => '/account/settings'),
}));

const auth = LocalAuthentication as jest.Mocked<typeof LocalAuthentication>;
const PUSH_PATH = '/api/v1/store/me/push-tokens';

async function renderSettings() {
  await renderApp(
    <SecurityGate>
      <PushProvider>
        <SettingsScreen />
      </PushProvider>
    </SecurityGate>,
  );
}

beforeEach(async () => {
  await resetState();
  pushPreference.resetForTests();
  biometricPreference.resetForTests();
  forgetPushToken();
  mockApi();
});

afterEach(teardown);

describe('Settings', () => {
  it('shows a guest only what applies', async () => {
    await renderSettings();
    expect(await screen.findByText('Follows your phone')).toBeOnTheScreen();
    expect(screen.getByLabelText('Version, 0.1.0')).toBeOnTheScreen();
    expect(screen.queryByRole('switch')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: /Order updates/ }));
    expect(router.push).toHaveBeenCalledWith('/sign-in');
  });

  it('turns order updates off, removing this phone from the account', async () => {
    await tokens.setSession('session-1');
    await pushPreference.set(true);
    await renderSettings();
    const toggle = await screen.findByRole('switch', { name: 'Order updates' });
    expect(toggle).toBeChecked();
    await waitFor(() => expect(callsTo(PUSH_PATH, 'PUT')).toHaveLength(1));

    await fireEvent.press(toggle);
    await waitFor(() => expect(callsTo(PUSH_PATH, 'DELETE')).toHaveLength(1));
    expect(pushPreference.get()).toBe(false);
    // Off: the soft prompt offers to turn them on again.
    expect(await screen.findByRole('button', { name: 'Allow notifications' })).toBeOnTheScreen();
  });

  it('turns biometric unlock on after a successful check', async () => {
    await tokens.setSession('session-1');
    await renderSettings();
    const toggle = await screen.findByRole('switch', { name: 'Unlock with Face ID' });
    expect(toggle).not.toBeChecked();
    await fireEvent.press(toggle);
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: 'Unlock with Face ID' })).toBeChecked(),
    );
    expect(auth.authenticateAsync).toHaveBeenCalledTimes(1);
    expect(biometricPreference.get()).toBe(true);
  });

  it('hides biometric unlock when nothing is enrolled', async () => {
    auth.isEnrolledAsync.mockResolvedValue(false);
    await tokens.setSession('session-1');
    await renderSettings();
    expect(await screen.findByText('Get order updates')).toBeOnTheScreen();
    expect(screen.queryByRole('switch', { name: /Unlock with/ })).toBeNull();
    auth.isEnrolledAsync.mockResolvedValue(true);
  });
});
