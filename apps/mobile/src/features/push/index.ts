/**
 * Push notifications for order updates. Mount `<PushProvider>` once (app/_layout.tsx); show
 * `<PushOptIn />` where a shopper would want order updates (order confirmation, Settings); call
 * `unregisterPushToken()` before deleting the account (sign-out does it by itself).
 */
export { ORDER_CHANNEL_ID, canUsePush, type PushPermission } from './native';
export { PushOptIn, type PushOptInProps, type PushOptInResult } from './PushOptIn';
export { PushProvider } from './PushProvider';
export { pushPreference, registerPushToken, unregisterPushToken } from './registration';
export { orderIdFromNotification, routeForResponse } from './routing';
export { usePushRegistration, type PushRegistrationStatus } from './usePushRegistration';
export { usePushSettings, type EnablePushResult, type PushSettings } from './usePushSettings';
