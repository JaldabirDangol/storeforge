import { useQueryClient } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { queryKeys } from '@/state/query-keys';
import { useSession } from '@/state/session';

const SAFE_ID = /^[\w-]{1,100}$/;

/** The order a notification is about (`data: { orderId }`), or null. */
export function orderIdFromNotification(notification: Notifications.Notification): string | null {
  const data: unknown = notification.request.content.data;
  if (!data || typeof data !== 'object') return null;
  const orderId = (data as Record<string, unknown>).orderId;
  return typeof orderId === 'string' && SAFE_ID.test(orderId) ? orderId : null;
}

/** The app route a tapped notification opens, or null. */
export function routeForResponse(response: Notifications.NotificationResponse): string | null {
  if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return null;
  const orderId = orderIdFromNotification(response.notification);
  return orderId ? `/orders/${orderId}` : null;
}

/** Responses already acted on in this run, so a remount does not open the order twice. */
const handled = new Set<string>();

/** Tests only. */
export function resetNotificationRoutingForTests(): void {
  handled.clear();
}

/**
 * Opens `/orders/<orderId>` when the shopper taps an order notification: while the app runs, and
 * on a cold start from a notification (`getLastNotificationResponseAsync`). The navigation waits
 * for the saved session to be read and for the biometric lock to be passed, so the order opens
 * after unlocking rather than above the lock screen.
 */
export function useNotificationRouting({ blocked }: { blocked: boolean }): void {
  const { status } = useSession();
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const accept = (response: Notifications.NotificationResponse | null) => {
      if (!live || !response) return;
      const id = response.notification.request.identifier;
      if (handled.has(id)) return;
      handled.add(id);
      const route = routeForResponse(response);
      if (route) setPending(route);
    };
    void Notifications.getLastNotificationResponseAsync()
      .then(accept)
      .catch(() => undefined);
    const subscription = Notifications.addNotificationResponseReceivedListener(accept);
    return () => {
      live = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!pending || blocked || status === 'loading') return;
    setPending(null);
    router.push(pending);
    void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
  }, [pending, blocked, status]);
}

/** An order update that arrives while the app is open refreshes that order and the order list. */
export function useRefreshOrdersOnPush(): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    const subscription = Notifications.addNotificationReceivedListener((notification) => {
      const orderId = orderIdFromNotification(notification);
      if (!orderId) return;
      // ['me', 'orders'] is the prefix of the list and of every order, this one included.
      void queryClient.invalidateQueries({ queryKey: queryKeys.orders });
    });
    return () => subscription.remove();
  }, [queryClient]);
}
