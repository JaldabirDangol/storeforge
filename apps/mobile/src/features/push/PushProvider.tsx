/**
 * Everything push notifications need while the app runs, mounted once in app/_layout.tsx (inside
 * the SecurityGate):
 * - foreground notifications show as a banner (`setNotificationHandler`);
 * - the Android "Order updates" channel exists;
 * - the device stays registered while signed in with order updates on (usePushRegistration);
 * - the token is removed just before the logout request, and order updates are turned off once
 *   signed out (a new person signing in on this phone decides for themselves);
 * - tapping an order notification opens the order, after the biometric lock if it is on;
 * - an order update that arrives in the foreground refreshes the order.
 */
import * as Notifications from 'expo-notifications';
import { useEffect, useRef, type ReactNode } from 'react';
import { api } from '@/api';
import { useSession, type SessionStatus } from '@/state/session';
import { useSecurity } from '../security/SecurityGate';
import { ensureOrderChannel } from './native';
import { forgetPushToken, pushPreference, unregisterBeforeLogout } from './registration';
import { useNotificationRouting, useRefreshOrdersOnPush } from './routing';
import { usePushRegistration } from './usePushRegistration';

const foregroundBehavior: Notifications.NotificationBehavior = {
  shouldShowBanner: true,
  shouldShowList: true,
  shouldPlaySound: false,
  shouldSetBadge: false,
};

export function PushProvider({ children }: { children: ReactNode }) {
  const { status } = useSession();
  const { locked } = useSecurity();

  useEffect(() => {
    Notifications.setNotificationHandler({ handleNotification: async () => foregroundBehavior });
    void ensureOrderChannel();
    api.use(unregisterBeforeLogout);
    return () => {
      api.eject(unregisterBeforeLogout);
      Notifications.setNotificationHandler(null);
    };
  }, []);

  useSignedOutCleanup(status);
  usePushRegistration();
  useNotificationRouting({ blocked: locked });
  useRefreshOrdersOnPush();

  return <>{children}</>;
}

/** Signed out (by the shopper, or because the session ended): order updates go off on this phone. */
function useSignedOutCleanup(status: SessionStatus) {
  const previous = useRef<SessionStatus>(status);
  useEffect(() => {
    const was = previous.current;
    previous.current = status;
    if (status !== 'signedOut') return;
    if (was === 'signedIn') forgetPushToken();
    void pushPreference.load().then((on) => {
      if (on) void pushPreference.set(false);
    });
  }, [status]);
}
