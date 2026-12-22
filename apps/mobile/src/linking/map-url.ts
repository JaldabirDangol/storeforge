/**
 * Maps an incoming link to an app route. Pure: no imports, so it is tested on its own and used by
 * app/+native-intent.tsx (expo-router's `redirectSystemPath`).
 *
 * Accepted links:
 * - The app scheme: `storeforge://product/<slug>`, `storeforge://category/<slug>`,
 *   `storeforge://orders/<id>`, and the other app routes listed in APP_ROUTES.
 * - Web links on the store host (EXPO_PUBLIC_STORE_URL), with the storefront's own paths
 *   (apps/web/src/routes/(store)/_store):
 *
 *   | Web path                          | App route                         |
 *   | --------------------------------- | --------------------------------- |
 *   | `/`                               | `/`                               |
 *   | `/p/<slug>` (also `/products/<slug>`) | `/product/<slug>`             |
 *   | `/c/<slug>`                       | `/category/<slug>`                |
 *   | `/collections/<slug>`             | `/category/<slug>?kind=collection` |
 *   | `/search?q=...`                   | `/search?q=...`                   |
 *   | `/cart`, `/wishlist`, `/checkout` | `/cart`, `/wishlist`, `/checkout` |
 *   | `/orders/<id>?payment=..#<token>` | `/orders/<id>?payment=..&token=..` |
 *   | `/account`                        | `/account`                        |
 *   | `/account/orders/<id>`            | `/orders/<id>`                    |
 *   | `/account/addresses`              | `/addresses`                      |
 *   | `/account/profile`                | `/account/profile`                |
 *   | `/account/sign-in`                | `/sign-in`                        |
 *
 * Anything else (another host, `/pages/...`, `/compare`, an unknown path) returns null: the caller
 * opens it in the browser or goes home.
 */

export const APP_SCHEME = 'storeforge';

/** App routes a `storeforge://` link may open directly (first path segment). */
const APP_ROUTES = new Set([
  '',
  'product',
  'category',
  'search',
  'cart',
  'wishlist',
  'checkout',
  'orders',
  'returns',
  'addresses',
  'account',
  'categories',
  'sign-in',
]);

/** Route segments that must be followed by exactly one id or slug. */
const NEEDS_ID = new Set(['product', 'category']);

const SAFE_SEGMENT = /^[\w.~-]{1,200}$/;

function segment(value: string | undefined): string | null {
  if (value === undefined) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return null;
  }
  return SAFE_SEGMENT.test(decoded) ? decoded : null;
}

function withQuery(path: string, query: Record<string, string | null | undefined>): string {
  const pairs = Object.entries(query).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].length > 0,
  );
  if (pairs.length === 0) return path;
  return `${path}?${pairs.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
}

function splitPath(pathname: string): string[] {
  return pathname.split('/').filter((part) => part.length > 0);
}

/** A store-host web path (and its query and fragment) to an app route, or null. */
export function mapWebPath(pathname: string, search: URLSearchParams, hash: string): string | null {
  const parts = splitPath(pathname);
  const [first, second, third] = parts;

  if (parts.length === 0) return '/';
  if ((first === 'p' || first === 'products') && parts.length === 2) {
    const slug = segment(second);
    return slug ? `/product/${slug}` : null;
  }
  if (first === 'c' && parts.length === 2) {
    const slug = segment(second);
    return slug ? `/category/${slug}` : null;
  }
  if (first === 'collections' && parts.length === 2) {
    const slug = segment(second);
    return slug ? `/category/${slug}?kind=collection` : null;
  }
  if (first === 'search' && parts.length === 1) {
    return withQuery('/search', { q: search.get('q') });
  }
  if ((first === 'cart' || first === 'wishlist' || first === 'checkout') && parts.length === 1) {
    return `/${first}`;
  }
  if (first === 'orders' && parts.length === 2) {
    const id = segment(second);
    if (!id) return null;
    // The guest order token travels in the fragment on the web (never sent to a server).
    const token = segment(hash.replace(/^#/, '') || undefined);
    return withQuery(`/orders/${id}`, { payment: search.get('payment'), token });
  }
  if (first === 'account') {
    if (parts.length === 1) return '/account';
    if (second === 'orders' && parts.length === 3) {
      const id = segment(third);
      return id ? `/orders/${id}` : null;
    }
    if (second === 'orders' && parts.length === 2) return '/orders';
    if (second === 'addresses' && parts.length === 2) return '/addresses';
    if (second === 'profile' && parts.length === 2) return '/account/profile';
    if (second === 'sign-in' && parts.length === 2) return '/sign-in';
  }
  return null;
}

/** An app path (`/product/x`, `product/x`) checked against the known routes, or null. */
export function mapAppPath(pathname: string, search: URLSearchParams): string | null {
  const parts = splitPath(pathname);
  const [first = '', second] = parts;
  if (!APP_ROUTES.has(first)) return null;
  if (NEEDS_ID.has(first) && (parts.length !== 2 || !segment(second))) return null;
  const safe = parts.map(segment);
  if (safe.some((s) => s === null)) return null;
  const path = `/${safe.join('/')}`;
  if (first === 'search') return withQuery('/search', { q: search.get('q') });
  if (first === 'orders') {
    return withQuery(path, {
      payment: search.get('payment'),
      token: segment(search.get('token') ?? undefined),
    });
  }
  return path;
}

function sameOrigin(url: URL, storeUrl: string): boolean {
  try {
    const store = new URL(storeUrl);
    return url.protocol === store.protocol && url.host === store.host;
  } catch {
    return false;
  }
}

/**
 * Maps a link to an app route, or returns null when the app has no screen for it.
 *
 * @param url A full URL (`storeforge://...`, `https://shop.example.com/...`) or an app path.
 * @param storeUrl The store host origin (EXPO_PUBLIC_STORE_URL).
 */
export function mapUrl(url: string, storeUrl: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('/')) {
    const parsed = new URL(trimmed, 'app://local');
    return mapAppPath(parsed.pathname, parsed.searchParams);
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol === `${APP_SCHEME}:`) {
    // storeforge://product/x parses with host "product"; storeforge:///product/x with no host.
    const host = parsed.host;
    const pathname = host ? `/${host}${parsed.pathname}` : parsed.pathname;
    return mapAppPath(pathname, parsed.searchParams);
  }

  if (
    (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
    sameOrigin(parsed, storeUrl)
  ) {
    return mapWebPath(parsed.pathname, parsed.searchParams, parsed.hash);
  }
  return null;
}

/**
 * The store's order page the payment return lands on (`/orders/<id>?payment=<state>`): the pay
 * WebView watches for it to close and show the result. Null for any other URL.
 */
export function matchOrderReturn(
  url: string,
  storeUrl: string,
): { orderId: string; payment: string | null } | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!sameOrigin(parsed, storeUrl)) return null;
  const parts = splitPath(parsed.pathname);
  const id = parts[0] === 'orders' && parts.length === 2 ? segment(parts[1]) : null;
  return id ? { orderId: id, payment: parsed.searchParams.get('payment') } : null;
}
