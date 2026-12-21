/**
 * Product pictures, review photos and the logo come as store-host paths such as
 * `/api/v1/store/media/<assetKey>/w640.webp`. They are served by the store host, so the app makes
 * them absolute with EXPO_PUBLIC_STORE_URL.
 */
import { env } from '../config/env';

/**
 * An absolute URL for a media path from the API, or null when there is none.
 * Absolute https (and http in development) URLs are returned as they are.
 */
export function mediaUrl(
  path: string | null | undefined,
  storeUrl: string = env.storeUrl,
): string | null {
  if (!path) return null;
  if (/^https:\/\//i.test(path) || (__DEV__ && /^http:\/\//i.test(path))) return path;
  if (!path.startsWith('/') || path.startsWith('//')) return null;
  if (!storeUrl) return null;
  return `${storeUrl.replace(/\/+$/, '')}${path}`;
}

export interface ImageFile {
  width: number;
  format: 'webp' | 'avif';
  url: string;
}

/**
 * expo-image sources for a `StoreImage`: every WebP width (decoded on both platforms), so
 * expo-image picks the size that fits the view. AVIF is left out: older Android phones cannot
 * decode it.
 */
export function imageSources(
  files: readonly ImageFile[] | null | undefined,
  storeUrl: string = env.storeUrl,
): { uri: string; width: number }[] {
  return (files ?? [])
    .filter((file) => file.format === 'webp')
    .flatMap((file) => {
      const uri = mediaUrl(file.url, storeUrl);
      return uri ? [{ uri, width: file.width }] : [];
    })
    .sort((a, b) => a.width - b.width);
}
