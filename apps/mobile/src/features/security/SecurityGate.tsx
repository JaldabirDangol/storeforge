/**
 * Biometric unlock: when the shopper turned it on (Settings, after a successful check) and is
 * signed in, the app shows app/lock.tsx on a cold start and when it comes back after more than a
 * minute in the background.
 *
 * It is a convenience gate against someone holding the unlocked phone, not encryption: the bearer
 * token stays in SecureStore and the api is unaware of it. Signing out turns it off.
 *
 * While the lock is on its way, and (iOS) while the app is in the app switcher, a plain cover
 * hides the screens underneath. Android would need FLAG_SECURE (a native module) to hide the
 * app-switcher thumbnail, so there it is not hidden.
 */
import { router, usePathname } from 'expo-router';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, Platform, StyleSheet, View, type AppStateStatus } from 'react-native';
import { useStorefront } from '@/data/storefront';
import { useSession } from '@/state/session';
import { Icon, useTheme } from '@/ui';
import {
  authenticate,
  readCapability,
  type AuthResult,
  type BiometricCapability,
} from './biometrics';
import { createFlagStore, useFlag } from './flag-store';

/** Time in the background after which the app locks again. */
export const LOCK_AFTER_MS = 60_000;
export const LOCK_ROUTE = '/lock';

/** "Unlock with Face ID" is on. Off by default; turned off at sign-out. */
export const biometricPreference = createFlagStore('biometric-lock');

export interface SecurityValue {
  /** null while the phone is being asked. */
  capability: BiometricCapability | null;
  /** The setting is on (and the shopper is signed in). */
  enabled: boolean;
  /** The lock screen must be passed before the app shows anything else. */
  locked: boolean;
  authenticating: boolean;
  /** Turning it on needs a successful check first; `ok` when the setting changed. */
  setEnabled: (on: boolean) => Promise<AuthResult>;
  /** Shows the system prompt; unlocks on success. */
  unlock: () => Promise<AuthResult>;
  /** Signs out (which turns the lock off) instead of unlocking. */
  signOutInstead: () => Promise<void>;
}

const unavailable: AuthResult = { ok: false, reason: 'unavailable' };

const SecurityContext = createContext<SecurityValue>({
  capability: null,
  enabled: false,
  locked: false,
  authenticating: false,
  setEnabled: async () => unavailable,
  unlock: async () => unavailable,
  signOutInstead: async () => undefined,
});

export function useSecurity(): SecurityValue {
  return useContext(SecurityContext);
}

export interface SecurityGateProps {
  children: ReactNode;
  /** Tests pass a clock. */
  now?: () => number;
}

export function SecurityGate({ children, now = Date.now }: SecurityGateProps) {
  const { status, signOut } = useSession();
  const preference = useFlag(biometricPreference);
  const storefront = useStorefront();
  const pathname = usePathname();
  const [capability, setCapability] = useState<BiometricCapability | null>(null);
  const [locked, setLocked] = useState(false);
  const [authenticating, setAuthenticating] = useState(false);
  const [appState, setAppState] = useState<AppStateStatus>(
    () => (AppState.currentState as AppStateStatus | null | undefined) ?? 'active',
  );
  const authenticatingRef = useRef(false);
  const backgroundSince = useRef<number | null>(null);
  const coldStartChecked = useRef(false);

  const enabled = status === 'signedIn' && preference === 'on';
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const nowRef = useRef(now);
  nowRef.current = now;

  // What the phone offers; read again on return, as the shopper may have enrolled or removed a face.
  useEffect(() => {
    let live = true;
    const refresh = () =>
      void readCapability().then((next) => {
        if (live) setCapability(next);
      });
    refresh();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') refresh();
    });
    return () => {
      live = false;
      subscription.remove();
    };
  }, []);

  // Cold start: lock once the saved session and the setting are known.
  useEffect(() => {
    if (coldStartChecked.current || status === 'loading' || preference === 'unknown') return;
    coldStartChecked.current = true;
    if (status === 'signedIn' && preference === 'on') setLocked(true);
  }, [status, preference]);

  // Sign-out (by the shopper or because the session expired) turns the lock off.
  useEffect(() => {
    if (status !== 'signedOut') return;
    setLocked(false);
    if (preference === 'on') void biometricPreference.set(false);
  }, [status, preference]);

  // Background for more than a minute: lock again on return.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      setAppState(next);
      // The system prompt (and the passcode screen on Android) can send the app to the
      // background; that is not the shopper leaving.
      if (authenticatingRef.current) return;
      if (next === 'background') {
        backgroundSince.current ??= nowRef.current();
      } else if (next === 'active') {
        const since = backgroundSince.current;
        backgroundSince.current = null;
        if (since !== null && enabledRef.current && nowRef.current() - since > LOCK_AFTER_MS) {
          setLocked(true);
        }
      }
    });
    return () => subscription.remove();
  }, []);

  // Show the lock screen above whatever is open, also when a link opened a screen above it.
  useEffect(() => {
    if (locked && pathname !== LOCK_ROUTE) router.push(LOCK_ROUTE);
  }, [locked, pathname]);

  const storeName = storefront.data?.name ?? null;

  const runCheck = useCallback(async (message: string): Promise<AuthResult> => {
    if (authenticatingRef.current) return { ok: false, reason: 'cancelled' };
    authenticatingRef.current = true;
    setAuthenticating(true);
    try {
      return await authenticate(message);
    } finally {
      authenticatingRef.current = false;
      setAuthenticating(false);
    }
  }, []);

  const unlock = useCallback(async () => {
    const result = await runCheck(storeName ? `Unlock ${storeName}` : 'Unlock the app');
    if (result.ok) setLocked(false);
    return result;
  }, [runCheck, storeName]);

  const setEnabled = useCallback(
    async (on: boolean): Promise<AuthResult> => {
      if (!on) {
        await biometricPreference.set(false);
        setLocked(false);
        return { ok: true };
      }
      const current = capability ?? (await readCapability());
      if (!current.available) return unavailable;
      const result = await runCheck(`Turn on ${current.method}`);
      if (result.ok) await biometricPreference.set(true);
      return result;
    },
    [capability, runCheck],
  );

  const signOutInstead = useCallback(async () => {
    await signOut();
    await biometricPreference.set(false);
    setLocked(false);
  }, [signOut]);

  const value = useMemo<SecurityValue>(
    () => ({
      capability,
      enabled,
      locked,
      authenticating,
      setEnabled,
      unlock,
      signOutInstead,
    }),
    [capability, enabled, locked, authenticating, setEnabled, unlock, signOutInstead],
  );

  const deciding = status === 'signedIn' && preference === 'unknown';
  const switcher = Platform.OS === 'ios' && enabled && appState !== 'active' && !authenticating;
  const cover = deciding || (locked && pathname !== LOCK_ROUTE) || switcher;

  return (
    <SecurityContext.Provider value={value}>
      {children}
      {cover ? <PrivacyCover /> : null}
    </SecurityContext.Provider>
  );
}

/** A plain screen in the app's background colour: nothing of the account shows through. */
function PrivacyCover() {
  const { colors } = useTheme();
  return (
    <View
      testID="privacy-cover"
      style={[StyleSheet.absoluteFill, styles.cover, { backgroundColor: colors.bg }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Icon name="lock-closed-outline" size="xl" color="textMuted" />
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { alignItems: 'center', justifyContent: 'center' },
});
