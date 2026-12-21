import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { router, usePathname } from 'expo-router';
import { AppState, Text, type AppStateStatus } from 'react-native';
import LockScreen from '../../../app/lock';
import { useSession, type SessionValue } from '@/state/session';
import { tokens } from '@/state/token-store';
import { describeMethod } from './biometrics';
import { LOCK_AFTER_MS, SecurityGate, biometricPreference, useSecurity } from './SecurityGate';
import { callsTo, mockApi, renderApp, resetState, teardown } from './testing';

jest.mock('expo-local-authentication', () => ({
  AuthenticationType: { FINGERPRINT: 1, FACIAL_RECOGNITION: 2, IRIS: 3 },
  hasHardwareAsync: jest.fn(async () => true),
  isEnrolledAsync: jest.fn(async () => true),
  supportedAuthenticationTypesAsync: jest.fn(async () => [2]),
  authenticateAsync: jest.fn(async () => ({ success: true })),
}));
jest.mock('expo-router', () => {
  const { useEffect } = require('react');
  return {
    router: {
      push: jest.fn(),
      back: jest.fn(),
      replace: jest.fn(),
      navigate: jest.fn(),
      dismissAll: jest.fn(),
      canGoBack: jest.fn(() => true),
      canDismiss: jest.fn(() => true),
    },
    usePathname: jest.fn(() => '/'),
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
  };
});

const auth = LocalAuthentication as jest.Mocked<typeof LocalAuthentication>;
const pathname = usePathname as jest.Mock;

/** Every AppState listener the app registered, called like the system would. */
async function appStateChange(next: AppStateStatus) {
  const listeners = (AppState.addEventListener as jest.Mock).mock.calls
    .filter(([type]) => type === 'change')
    .map(([, listener]) => listener as (status: AppStateStatus) => void);
  await act(async () => listeners.forEach((listener) => listener(next)));
}

let security: ReturnType<typeof useSecurity>;
let session: SessionValue;
function Probe() {
  security = useSecurity();
  session = useSession();
  return (
    <Text>
      {session.status}|{security.locked ? 'locked' : 'open'}|{security.enabled ? 'on' : 'off'}
    </Text>
  );
}

let clock = 1_000_000;
const now = () => clock;

async function renderGate(ui = <Probe />) {
  await renderApp(<SecurityGate now={now}>{ui}</SecurityGate>);
}

beforeEach(async () => {
  await resetState();
  biometricPreference.resetForTests();
  mockApi();
  pathname.mockReturnValue('/');
  clock = 1_000_000;
});

afterEach(teardown);

describe('describeMethod', () => {
  const { FACIAL_RECOGNITION: FACE, FINGERPRINT: FINGER } = LocalAuthentication.AuthenticationType;
  it('names the method the phone has', () => {
    expect(describeMethod([FACE], 'ios').method).toBe('Face ID');
    expect(describeMethod([FINGER], 'ios').method).toBe('Touch ID');
    expect(describeMethod([FINGER], 'android').method).toBe('fingerprint');
    expect(describeMethod([FACE, FINGER], 'android').method).toBe('fingerprint or face');
    expect(describeMethod([FACE], 'android').method).toBe('face unlock');
  });
});

describe('SecurityGate', () => {
  it('locks on a cold start when it is on and signed in', async () => {
    await tokens.setSession('session-1');
    await biometricPreference.set(true);
    await renderGate();
    await waitFor(() => expect(screen.getByText('signedIn|locked|on')).toBeOnTheScreen());
    expect(router.push).toHaveBeenCalledWith('/lock');
    // The screens underneath are covered until the lock screen is up.
    expect(screen.getByTestId('privacy-cover', { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it('does not lock a signed-out shopper, and turns itself off', async () => {
    await biometricPreference.set(true);
    await renderGate();
    await waitFor(() => expect(screen.getByText('signedOut|open|off')).toBeOnTheScreen());
    expect(router.push).not.toHaveBeenCalled();
    await waitFor(() => expect(biometricPreference.get()).toBe(false));
  });

  it('needs a successful check to turn on', async () => {
    await tokens.setSession('session-1');
    await renderGate();
    await waitFor(() => expect(screen.getByText('signedIn|open|off')).toBeOnTheScreen());

    auth.authenticateAsync.mockResolvedValueOnce({ success: false, error: 'user_cancel' });
    await act(async () => {
      await security.setEnabled(true);
    });
    expect(biometricPreference.get()).toBe(false);

    await act(async () => {
      await security.setEnabled(true);
    });
    expect(auth.authenticateAsync).toHaveBeenLastCalledWith(
      expect.objectContaining({ promptMessage: 'Turn on Face ID', disableDeviceFallback: false }),
    );
    await waitFor(() => expect(screen.getByText('signedIn|open|on')).toBeOnTheScreen());
  });

  it('locks after more than a minute in the background, not after less', async () => {
    await tokens.setSession('session-1');
    await renderGate();
    await waitFor(() => expect(screen.getByText('signedIn|open|off')).toBeOnTheScreen());
    await act(async () => {
      await security.setEnabled(true);
    });
    await waitFor(() => expect(screen.getByText('signedIn|open|on')).toBeOnTheScreen());

    await appStateChange('background');
    clock += 30_000;
    await appStateChange('active');
    expect(screen.getByText('signedIn|open|on')).toBeOnTheScreen();

    await appStateChange('background');
    clock += LOCK_AFTER_MS + 1;
    await appStateChange('active');
    await waitFor(() => expect(screen.getByText('signedIn|locked|on')).toBeOnTheScreen());
    expect(router.push).toHaveBeenCalledWith('/lock');
  });

  it('unlocks on a successful check, stays locked on a failed one', async () => {
    await tokens.setSession('session-1');
    await biometricPreference.set(true);
    await renderGate();
    await waitFor(() => expect(screen.getByText('signedIn|locked|on')).toBeOnTheScreen());

    auth.authenticateAsync.mockResolvedValueOnce({
      success: false,
      error: 'authentication_failed',
    });
    await act(async () => {
      await security.unlock();
    });
    expect(screen.getByText('signedIn|locked|on')).toBeOnTheScreen();

    await act(async () => {
      await security.unlock();
    });
    await waitFor(() => expect(screen.getByText('signedIn|open|on')).toBeOnTheScreen());
  });

  it('turns off at sign-out', async () => {
    await tokens.setSession('session-1');
    await biometricPreference.set(true);
    await renderGate();
    await waitFor(() => expect(screen.getByText('signedIn|locked|on')).toBeOnTheScreen());
    await act(() => session.signOut());
    await waitFor(() => expect(screen.getByText('signedOut|open|off')).toBeOnTheScreen());
    expect(biometricPreference.get()).toBe(false);
  });
});

describe('lock screen', () => {
  async function renderLock() {
    await tokens.setSession('session-1');
    await biometricPreference.set(true);
    pathname.mockReturnValue('/lock');
    await renderGate(
      <>
        <Probe />
        <LockScreen />
      </>,
    );
  }

  it('asks for Face ID on open and leaves once unlocked', async () => {
    await renderLock();
    await waitFor(() => expect(auth.authenticateAsync).toHaveBeenCalledTimes(1));
    expect(auth.authenticateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ promptMessage: 'Unlock Himal' }),
    );
    await waitFor(() => expect(screen.getByText('signedIn|open|on')).toBeOnTheScreen());
    await waitFor(() => expect(router.back).toHaveBeenCalled());
  });

  it('retries with the button and offers sign-out instead', async () => {
    auth.authenticateAsync.mockResolvedValueOnce({
      success: false,
      error: 'authentication_failed',
    });
    await renderLock();
    expect(await screen.findByText("That didn't work. Try again.")).toBeOnTheScreen();
    expect(await screen.findByText('Himal is locked')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Sign out instead' }));
    await waitFor(() => expect(screen.getByText('signedOut|open|off')).toBeOnTheScreen());
    expect(callsTo('/api/v1/store/auth/logout', 'POST')).toHaveLength(1);
    expect(router.dismissAll).toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith('/');
  });

  it('unlocks from the button after a cancelled prompt', async () => {
    auth.authenticateAsync.mockResolvedValueOnce({ success: false, error: 'user_cancel' });
    await renderLock();
    await waitFor(() => expect(auth.authenticateAsync).toHaveBeenCalledTimes(1));
    await fireEvent.press(await screen.findByRole('button', { name: 'Unlock with Face ID' }));
    await waitFor(() => expect(screen.getByText('signedIn|open|on')).toBeOnTheScreen());
  });
});
