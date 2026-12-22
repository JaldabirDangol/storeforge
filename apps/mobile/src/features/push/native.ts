/**
 * The thin layer over expo-notifications, expo-device and expo-constants that the push feature
 * uses. Every call degrades to "not available" instead of throwing: simulators, Expo Go and a
 * build without an EAS project id get no push token, and the rest of the app carries on.
 */
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Linking, Platform } from 'react-native';
import { env } from '@/config/env';

/**
 * The Android channel order updates arrive on. app.config.ts names it as the default channel of
 * the expo-notifications plugin, so a push sent without `channelId` (the api sends none) uses it.
 */
export const ORDER_CHANNEL_ID = 'orders';

export type PushPlatform = 'ios' | 'android';

/**
 * `granted`: may show notifications. `undetermined`: never asked (or may ask again).
 * `denied`: turned off for the app; only the phone's settings can turn it back on.
 */
export type PushPermission = 'granted' | 'denied' | 'undetermined';

export function pushPlatform(): PushPlatform | null {
  return Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : null;
}

/** The EAS project id Expo push tokens are issued for, or null when the build has none. */
export function pushProjectId(): string | null {
  return env.easProjectId || Constants.easConfig?.projectId || null;
}

/** False on simulators and emulators, on the web, and in builds without an EAS project id. */
export function canUsePush(): boolean {
  return Device.isDevice && pushPlatform() !== null && pushProjectId() !== null;
}

/** Android 8+: notifications need a channel, and Android 13 asks for permission only once one exists. */
export async function ensureOrderChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync(ORDER_CHANNEL_ID, {
      name: 'Order updates',
      description: 'When an order is confirmed, shipped, delivered or cancelled',
      importance: Notifications.AndroidImportance.HIGH,
      showBadge: true,
    });
  } catch {
    // Without the channel Android uses its fallback one; nothing else to do.
  }
}

function toPermission(status: Notifications.NotificationPermissionsStatus): PushPermission {
  const ios = status.ios?.status;
  if (
    status.granted ||
    ios === Notifications.IosAuthorizationStatus.PROVISIONAL ||
    ios === Notifications.IosAuthorizationStatus.EPHEMERAL
  ) {
    return 'granted';
  }
  // Android lets the app ask twice; after that (and on iOS after one "Don't Allow") only the
  // phone's settings can turn notifications on.
  if (status.status === 'denied') return status.canAskAgain ? 'undetermined' : 'denied';
  return 'undetermined';
}

export async function readPermission(): Promise<PushPermission> {
  try {
    return toPermission(await Notifications.getPermissionsAsync());
  } catch {
    return 'undetermined';
  }
}

/** Shows the system prompt (only after the shopper accepted the app's own explanation). */
export async function askPermission(): Promise<PushPermission> {
  try {
    await ensureOrderChannel();
    return toPermission(
      await Notifications.requestPermissionsAsync({
        ios: { allowAlert: true, allowSound: true, allowBadge: false },
      }),
    );
  } catch {
    return readPermission();
  }
}

/**
 * This device's Expo push token, or null: no device, no project id, no permission, or Expo could
 * not be reached (it is fetched from Expo's servers the first time).
 */
export async function fetchExpoPushToken(): Promise<string | null> {
  const projectId = pushProjectId();
  if (!canUsePush() || !projectId) return null;
  if ((await readPermission()) !== 'granted') return null;
  try {
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    return data || null;
  } catch {
    return null;
  }
}

/** The phone's settings page for this app, where notifications can be turned back on. */
export function openAppSettings(): void {
  void Linking.openSettings().catch(() => undefined);
}
