/**
 * Expo app config. Every value that differs per store comes from EXPO_PUBLIC_* variables set in
 * the shell or in EAS (see README.md); nothing here reads a file of secrets.
 *
 * Placeholders to replace per store before a release:
 * - `ios.bundleIdentifier` and `android.package` (`np.storeforge.shop`), or set
 *   STORE_APP_ID to the store's own reverse-domain id.
 * - The app name: EXPO_PUBLIC_STORE_NAME (falls back to "Storeforge Shop").
 */
import type { ConfigContext, ExpoConfig } from 'expo/config';

const env = process.env;

/** Reads an https origin (scheme and host, no path) or returns null. */
function origin(value: string | undefined): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url;
  } catch {
    return null;
  }
}

const storeUrl = origin(env.EXPO_PUBLIC_STORE_URL);
// App links only make sense on a real https store host.
const linkHost = storeUrl?.protocol === 'https:' ? storeUrl.hostname : null;
const appId = env.STORE_APP_ID || 'np.storeforge.shop';
const name = env.EXPO_PUBLIC_STORE_NAME || 'Storeforge Shop';
const easProjectId = env.EXPO_PUBLIC_EAS_PROJECT_ID || undefined;

/** Web paths the store host owns that the app opens (see src/linking/map-url.ts). */
const linkPaths = ['/p/', '/products/', '/c/', '/collections/', '/orders/', '/account/orders/'];

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name,
  slug: 'storeforge-shop',
  scheme: 'storeforge',
  version: '0.1.0',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  ios: {
    bundleIdentifier: appId,
    supportsTablet: true,
    ...(linkHost ? { associatedDomains: [`applinks:${linkHost}`] } : {}),
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: appId,
    ...(linkHost
      ? {
          intentFilters: [
            {
              action: 'VIEW',
              autoVerify: true,
              data: linkPaths.map((pathPrefix) => ({
                scheme: 'https',
                host: linkHost,
                pathPrefix,
              })),
              category: ['BROWSABLE', 'DEFAULT'],
            },
          ],
        }
      : {}),
  },
  plugins: [
    'expo-router',
    ['expo-secure-store', { configureAndroidBackup: true }],
    [
      'expo-local-authentication',
      { faceIDPermission: 'Allow $(PRODUCT_NAME) to use Face ID to unlock the app.' },
    ],
    ['expo-notifications', { defaultChannel: 'orders' }],
    'expo-web-browser',
    ['expo-splash-screen', { backgroundColor: '#fbfaf8', dark: { backgroundColor: '#0d1012' } }],
  ],
  experiments: {
    typedRoutes: false,
  },
  extra: {
    apiUrl: env.EXPO_PUBLIC_API_URL ?? '',
    storeId: env.EXPO_PUBLIC_STORE_ID ?? '',
    storeUrl: env.EXPO_PUBLIC_STORE_URL ?? '',
    ...(easProjectId ? { eas: { projectId: easProjectId } } : {}),
  },
});
