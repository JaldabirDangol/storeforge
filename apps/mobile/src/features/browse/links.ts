import { router, type Href } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { env } from '@/config/env';
import { mapUrl } from '@/linking/map-url';

/** A store link (`/c/shoes`, a full store URL, another site) as an app route or an https URL. */
export function resolveStoreLink(
  href: string,
  storeUrl: string = env.storeUrl,
): { route: string } | { url: string } | null {
  const trimmed = href.trim();
  if (!trimmed) return null;
  const absolute =
    trimmed.startsWith('/') && !trimmed.startsWith('//') && storeUrl
      ? `${storeUrl.replace(/\/+$/, '')}${trimmed}`
      : trimmed;
  const route = mapUrl(absolute, storeUrl);
  if (route) return { route };
  return /^https:\/\//i.test(absolute) ? { url: absolute } : null;
}

/** Opens a link the store set (a banner, the returns policy): in the app when it can. */
export function openStoreLink(href: string): void {
  const target = resolveStoreLink(href);
  if (!target) return;
  if ('route' in target) router.push(target.route as Href);
  else void WebBrowser.openBrowserAsync(target.url).catch(() => undefined);
}
