/**
 * expo-router's hook for links that open the app (deep links, app links, push taps). It maps
 * `storeforge://...` and store-host web paths to app routes (src/linking/map-url.ts). A link the
 * app has no screen for opens the home screen.
 */
import { env } from '@/config/env';
import { mapUrl } from '@/linking/map-url';

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    return mapUrl(path, env.storeUrl) ?? '/';
  } catch {
    return '/';
  }
}
