/**
 * Registering this device's Expo push token with the api for the signed-in shopper
 * (`PUT /store/me/push-tokens`) and removing it (`DELETE /store/me/push-tokens`), which the api
 * expects before signing out (docs/api/conventions.md). The server pushes order status changes
 * with `data: { orderId }`.
 */
import { api, unwrap, type ApiClient } from '@/api';
import { tokens } from '@/state/token-store';
import { createFlagStore } from '../security/flag-store';
import { fetchExpoPushToken, pushPlatform } from './native';

/** The shopper turned order updates on (after the soft prompt). Off by default and after sign-out. */
export const pushPreference = createFlagStore('push');

/** The shopper said "Not now" to the soft prompt: screens other than Settings stop offering it. */
export const pushPromptDismissed = createFlagStore('push-prompt-dismissed');

/** The token registered for the current session in this run (not stored: Expo gives it again). */
let registered: string | null = null;

export function registeredPushToken(): string | null {
  return registered;
}

/** Forgets the registered token without telling the server (the session already ended). */
export function forgetPushToken(): void {
  registered = null;
}

/**
 * Registers this device for the signed-in shopper. Returns the token, or null when there is
 * nothing to register (signed out, no permission, simulator, no EAS project id).
 * Throws an ApiError when the api refused or could not be reached.
 */
export async function registerPushToken(token?: string | null): Promise<string | null> {
  const platform = pushPlatform();
  if (!tokens.session() || !platform) return null;
  const value = token ?? (await fetchExpoPushToken());
  if (!value || !tokens.session()) return null;
  const previous = registered;
  await unwrap(api.PUT('/api/v1/store/me/push-tokens', { body: { token: value, platform } }));
  registered = value;
  if (previous && previous !== value) {
    // Expo issued a new token for this device: the old one would only fail on the server.
    await unwrap(api.DELETE('/api/v1/store/me/push-tokens', { body: { token: previous } })).catch(
      () => undefined,
    );
  }
  return value;
}

/**
 * Stops push notifications to this device for the signed-in shopper. Call it before signing out
 * and before deleting the account; the PushProvider also calls it on every sign-out (it runs
 * just before `POST /store/auth/logout` goes out).
 *
 * Returns true when the server confirmed, or when there was nothing to remove; false when the
 * request failed (offline). Never throws.
 */
export async function unregisterPushToken(): Promise<boolean> {
  if (!tokens.session()) {
    registered = null;
    return true;
  }
  // Nothing was registered in this run and order updates are off: nothing to remove.
  if (!registered && !pushPreference.get()) return true;
  const value = registered ?? (await fetchExpoPushToken());
  if (!value) return true;
  try {
    await unwrap(api.DELETE('/api/v1/store/me/push-tokens', { body: { token: value } }));
    if (registered === value) registered = null;
    return true;
  } catch {
    return false;
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    void promise.then((value) => {
      clearTimeout(timer);
      resolve(value);
    });
  });
}

const LOGOUT_PATH = '/api/v1/store/auth/logout';
/** Sign-out waits at most this long for the token to be removed. */
const UNREGISTER_TIMEOUT_MS = 4_000;

type Middleware = Parameters<ApiClient['use']>[0];

/**
 * An api client middleware that removes the push token just before the logout request goes out,
 * while the session token is still valid: `useSession().signOut()` calls logout first and only
 * then clears the token, and the logout revokes the session (a DELETE after it would be 401).
 */
export const unregisterBeforeLogout: Middleware = {
  async onRequest({ request, schemaPath }) {
    if (request.method === 'POST' && schemaPath === LOGOUT_PATH) {
      await withTimeout(unregisterPushToken(), UNREGISTER_TIMEOUT_MS, false);
    }
    return undefined;
  },
};
