/**
 * Offline viewing. `useIsOffline()` (src/state) says whether the phone is offline; TanStack
 * Query's onlineManager follows NetInfo and its focusManager follows AppState (both wired by
 * `wireQueryEnvironment()` in AppProviders), and the last good cart and wishlist answers are
 * seeded from the device at start (OfflineSeed). `<OfflineBanner />` is the app-wide notice.
 */
export { BACK_ONLINE_MESSAGE, OFFLINE_MESSAGE, OfflineBanner } from './OfflineBanner';
