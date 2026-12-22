import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useSession } from '@/state/session';
import { useFlag } from '../security/flag-store';
import {
  askPermission,
  canUsePush,
  openAppSettings,
  readPermission,
  type PushPermission,
} from './native';
import { pushPreference, pushPromptDismissed, unregisterPushToken } from './registration';

export type EnablePushResult = 'enabled' | 'denied' | 'unavailable';

export interface PushSettings {
  /** A real device in a build with an EAS project id. */
  available: boolean;
  isSignedIn: boolean;
  /** The stored setting or the permission is still being read. */
  loading: boolean;
  /** The shopper turned order updates on and the phone allows notifications. */
  enabled: boolean;
  /** The app's switch is on (the phone may still block notifications). */
  preference: boolean;
  permission: PushPermission | null;
  /** Asks the phone for permission when needed, then turns order updates on. */
  enable: () => Promise<EnablePushResult>;
  /** Removes this device from the account, then turns order updates off. False when offline. */
  disable: () => Promise<boolean>;
  /** "Not now" on the soft prompt. */
  dismissPrompt: () => Promise<void>;
  promptDismissed: boolean;
  openSettings: () => void;
}

/** The state behind PushOptIn and the Notifications section of Settings. */
export function usePushSettings(): PushSettings {
  const { isSignedIn } = useSession();
  const preference = useFlag(pushPreference);
  const dismissed = useFlag(pushPromptDismissed);
  const [permission, setPermission] = useState<PushPermission | null>(null);
  const available = canUsePush();

  // Read again on return to the app: the shopper may have changed it in the phone's settings.
  useEffect(() => {
    let live = true;
    const refresh = () =>
      void readPermission().then((next) => {
        if (live) setPermission(next);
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

  const enable = useCallback(async (): Promise<EnablePushResult> => {
    if (!canUsePush()) return 'unavailable';
    let next = await readPermission();
    if (next === 'undetermined') next = await askPermission();
    setPermission(next);
    if (next !== 'granted') return 'denied';
    await pushPreference.set(true);
    return 'enabled';
  }, []);

  const disable = useCallback(async (): Promise<boolean> => {
    const removed = await unregisterPushToken();
    if (removed) await pushPreference.set(false);
    return removed;
  }, []);

  const dismissPrompt = useCallback(() => pushPromptDismissed.set(true), []);

  return {
    available,
    isSignedIn,
    loading: preference === 'unknown' || permission === null,
    enabled: preference === 'on' && permission === 'granted',
    preference: preference === 'on',
    permission,
    enable,
    disable,
    dismissPrompt,
    promptDismissed: dismissed === 'on',
    openSettings: openAppSettings,
  };
}
