import { onlineManager } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useSession } from '@/state/session';
import { useFlag } from '../security/flag-store';
import { fetchExpoPushToken } from './native';
import { pushPreference, registerPushToken } from './registration';

export type PushRegistrationStatus =
  'off' | 'registering' | 'registered' | 'unavailable' | 'failed';

/**
 * Keeps this device registered for order updates while the shopper is signed in and has turned
 * them on (`pushPreference`, set by the soft prompt or Settings): gets the Expo push token and
 * `PUT`s it, again when Expo issues a new one, and retries a failed attempt when the app comes
 * back online or to the foreground. Mounted once, by the PushProvider.
 */
export function usePushRegistration(): { status: PushRegistrationStatus; token: string | null } {
  const { isSignedIn } = useSession();
  const enabled = useFlag(pushPreference) === 'on';
  const [status, setStatus] = useState<PushRegistrationStatus>('off');
  const [token, setToken] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const failed = useRef(false);

  useEffect(() => {
    if (!isSignedIn || !enabled) {
      setStatus('off');
      setToken(null);
      return;
    }
    let live = true;
    const run = async (next?: string | null) => {
      setStatus('registering');
      try {
        const value = await registerPushToken(next);
        if (!live) return;
        failed.current = false;
        setToken(value);
        setStatus(value ? 'registered' : 'unavailable');
      } catch {
        if (!live) return;
        failed.current = true;
        setStatus('failed');
      }
    };
    void run();
    // The device token can change (reinstall, restore, OS refresh): register the new Expo token.
    const subscription = Notifications.addPushTokenListener(() => {
      void fetchExpoPushToken().then((next) => {
        if (live && next) void run(next);
      });
    });
    return () => {
      live = false;
      subscription.remove();
    };
  }, [isSignedIn, enabled, attempt]);

  // A failed registration (offline, server error) is tried again on reconnect or foreground.
  useEffect(() => {
    const retry = () => {
      if (failed.current) {
        failed.current = false;
        setAttempt((n) => n + 1);
      }
    };
    const unsubscribe = onlineManager.subscribe((online) => {
      if (online) retry();
    });
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') retry();
    });
    return () => {
      unsubscribe();
      appState.remove();
    };
  }, []);

  return { status, token };
}
