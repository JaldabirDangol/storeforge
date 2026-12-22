/**
 * Build-time settings, from app.config.ts `extra` (filled from EXPO_PUBLIC_* variables), with the
 * inlined EXPO_PUBLIC_* values as a fallback. See README.md for what each one is.
 */
import Constants from 'expo-constants';

export interface AppEnv {
  /** Origin of the api host, e.g. `https://api.example.com`. Paths already hold `/api/v1`. */
  apiUrl: string;
  /** The store (tenant) id, sent as `X-Store-Id` on every request. */
  storeId: string;
  /** Origin of the store host, e.g. `https://shop.example.com`: media URLs, web links, payments. */
  storeUrl: string;
  /** EAS project id, needed for Expo push tokens; empty when push is not set up. */
  easProjectId: string;
}

type Extra = Partial<Record<'apiUrl' | 'storeId' | 'storeUrl', string>> & {
  eas?: { projectId?: string };
};

const stripSlash = (value: string) => value.replace(/\/+$/, '');

/** Pure, for tests: picks each value from `extra` first, then from the inlined variables. */
export function readEnv(extra: Extra | undefined, inlined: Record<string, string | undefined>) {
  return {
    apiUrl: stripSlash(extra?.apiUrl || inlined.EXPO_PUBLIC_API_URL || ''),
    storeId: extra?.storeId || inlined.EXPO_PUBLIC_STORE_ID || '',
    storeUrl: stripSlash(extra?.storeUrl || inlined.EXPO_PUBLIC_STORE_URL || ''),
    easProjectId: extra?.eas?.projectId || inlined.EXPO_PUBLIC_EAS_PROJECT_ID || '',
  } satisfies AppEnv;
}

export const env: AppEnv = readEnv(Constants.expoConfig?.extra as Extra | undefined, {
  // Written out one by one: Expo inlines only literal `process.env.EXPO_PUBLIC_*` reads.
  EXPO_PUBLIC_API_URL: process.env.EXPO_PUBLIC_API_URL,
  EXPO_PUBLIC_STORE_ID: process.env.EXPO_PUBLIC_STORE_ID,
  EXPO_PUBLIC_STORE_URL: process.env.EXPO_PUBLIC_STORE_URL,
  EXPO_PUBLIC_EAS_PROJECT_ID: process.env.EXPO_PUBLIC_EAS_PROJECT_ID,
});

/** False when the build was made without the api host or store id: the app shows a notice. */
export const isConfigured = Boolean(env.apiUrl && env.storeId && env.storeUrl);
