/**
 * What the payment WebView may load. The provider's pages and the store's return address are
 * https; the store's order page (`/orders/<id>?payment=<state>`) ends the payment and closes the
 * WebView. A wallet app opened by the provider page (a known app scheme) goes to the system;
 * anything else is blocked.
 */
import { matchOrderReturn } from '@/linking/map-url';

/** App schemes of the payment providers' wallet apps. */
export const PROVIDER_APP_SCHEMES = ['khalti', 'esewa'] as const;
/** Android packages of the providers' wallet apps, for `intent:` links. */
export const PROVIDER_APP_PACKAGES = ['com.khalti', 'com.f1soft.esewa'] as const;

export type NavigationDecision =
  /** Reached the store's order page: close and show the result. */
  | { kind: 'return'; orderId: string; payment: string | null }
  | { kind: 'allow' }
  /** Hand to the system (a wallet app). */
  | { kind: 'external'; url: string }
  | { kind: 'block' };

function schemeOf(url: string): string | null {
  const match = /^([a-z][a-z0-9+.-]*):/i.exec(url);
  return match ? match[1]!.toLowerCase() : null;
}

function isProviderIntent(url: string): boolean {
  // intent://...#Intent;scheme=khalti;package=com.khalti;end
  const fragment = url.split('#Intent;')[1];
  if (!fragment) return false;
  const parts = new Map(
    fragment
      .split(';')
      .map((p) => p.split('=') as [string, string | undefined])
      .filter((p): p is [string, string] => typeof p[1] === 'string'),
  );
  const pkg = parts.get('package');
  const scheme = parts.get('scheme')?.toLowerCase();
  return (
    (pkg !== undefined && (PROVIDER_APP_PACKAGES as readonly string[]).includes(pkg)) ||
    (pkg === undefined &&
      scheme !== undefined &&
      (PROVIDER_APP_SCHEMES as readonly string[]).includes(scheme))
  );
}

export function decideNavigation(
  url: string,
  storeUrl: string,
  orderId: string,
): NavigationDecision {
  const back = matchOrderReturn(url, storeUrl);
  if (back) {
    // Another order's page is not this payment's end.
    return back.orderId === orderId ? { kind: 'return', ...back } : { kind: 'block' };
  }
  const scheme = schemeOf(url);
  if (scheme === 'https') return { kind: 'allow' };
  // The local form page (eSewa) starts from a blank document.
  if (url === 'about:blank' || url === 'about:srcdoc') return { kind: 'allow' };
  if (scheme && (PROVIDER_APP_SCHEMES as readonly string[]).includes(scheme)) {
    return { kind: 'external', url };
  }
  if (scheme === 'intent' && isProviderIntent(url)) return { kind: 'external', url };
  return { kind: 'block' };
}
