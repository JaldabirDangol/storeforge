/**
 * Storefront settings for the current store host, read from the API during
 * the server render. The store is resolved by the API from the original Host
 * (sent as X-Forwarded-Host; the API must trust it only from the internal
 * network, see the open question in api.ts).
 */
import { createServerFn } from '@tanstack/react-start';
import { getRequestHeader, getRequestHost } from '@tanstack/react-start/server';
import { apiBaseUrl, buildApiRequest } from './api';

/** Assumed endpoint; the store settings module (Phase 2, task 28) defines it. */
export const STOREFRONT_PATH = '/api/v1/store/storefront';

export interface StoreLink {
  label: string;
  href: string;
}

export interface Storefront {
  name: string;
  /** Logo image URL (https or a path on this host). */
  logoUrl: string | null;
  /** Merchant brand colour as #rrggbb; the theme engine derives the accent. */
  brandColor: string | null;
  /** One-line promo bar, e.g. "Cash on delivery across Nepal". */
  promo: string | null;
  categories: StoreLink[];
  contact: { phone: string | null; email: string | null };
  social: StoreLink[];
  returnsUrl: string | null;
  /** True only for the development fallback when the API is not running. */
  sample?: boolean;
}

const str = (v: unknown, max = 500): string | null =>
  typeof v === 'string' && v.trim() !== '' && v.length <= max ? v.trim() : null;

/** Only https URLs or same-host paths become links or images. */
export function safeUrl(v: unknown): string | null {
  const s = str(v, 2000);
  if (!s) return null;
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  try {
    const url = new URL(s);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function links(v: unknown, max = 12): StoreLink[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((item: unknown) => {
      const r = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>;
      const label = str(r.label ?? r.name, 60);
      const href = safeUrl(r.href ?? r.url ?? r.path);
      return label && href ? { label, href } : null;
    })
    .filter((x): x is StoreLink => x !== null)
    .slice(0, max);
}

/** Reads the API body defensively: anything malformed is dropped, never rendered raw. */
export function parseStorefront(body: unknown): Storefront | null {
  if (typeof body !== 'object' || body === null) return null;
  const r = body as Record<string, unknown>;
  const name = str(r.name, 120);
  if (!name) return null;
  const contact = (typeof r.contact === 'object' && r.contact !== null ? r.contact : {}) as Record<
    string,
    unknown
  >;
  const brand = str(r.brandColor, 7);
  return {
    name,
    logoUrl: safeUrl(r.logoUrl),
    brandColor: brand && /^#[0-9a-f]{6}$/i.test(brand) ? brand : null,
    promo: str(r.promo, 160),
    categories: links(r.categories, 8),
    contact: { phone: str(contact.phone, 30), email: str(contact.email, 200) },
    social: links(r.social, 6),
    returnsUrl: safeUrl(r.returnsUrl),
  };
}

/** Shown only in development when the API is not running; labelled as sample data. */
export const SAMPLE_STOREFRONT: Storefront = {
  name: 'Sample store',
  logoUrl: null,
  brandColor: '#7a2e1f',
  promo: 'Sample data: the API is not running, so this store is a placeholder.',
  categories: [],
  contact: { phone: null, email: null },
  social: [],
  returnsUrl: null,
  sample: true,
};

export type StorefrontResult =
  { status: 'ok'; store: Storefront } | { status: 'not-found' } | { status: 'unavailable' };

export const getStorefront = createServerFn({ method: 'GET' }).handler(
  async (): Promise<StorefrontResult> => {
    const headers = new Headers();
    const host = getRequestHost();
    if (host) headers.set('x-forwarded-host', host);
    let res: Response;
    try {
      res = await fetch(
        buildApiRequest(STOREFRONT_PATH, {
          baseUrl: apiBaseUrl(),
          cookie: getRequestHeader('cookie'),
          init: { headers },
        }),
      );
    } catch (error) {
      if (process.env.NODE_ENV !== 'production') return { status: 'ok', store: SAMPLE_STOREFRONT };
      console.error('storefront: API unreachable', { error: String(error) });
      return { status: 'unavailable' };
    }
    if (res.status === 404) {
      // Until the endpoint exists the API answers 404 for everything; keep dev usable.
      if (process.env.NODE_ENV !== 'production') return { status: 'ok', store: SAMPLE_STOREFRONT };
      return { status: 'not-found' };
    }
    if (!res.ok) return { status: 'unavailable' };
    const store = parseStorefront(await res.json().catch(() => null));
    return store ? { status: 'ok', store } : { status: 'unavailable' };
  },
);
