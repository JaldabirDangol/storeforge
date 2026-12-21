/**
 * Storefront settings for the current store host, read from the API during
 * the server render. The API resolves the store from the original host, sent
 * as X-Forwarded-Host; it trusts that header only from loopback and private
 * addresses (the web container's internal network), and answers 404 for a
 * host that is not one of its stores.
 */
import type { Appearance, HeadingFont } from '@storeforge/contracts';
import { createServerFn } from '@tanstack/react-start';
import {
  getRequestHeader,
  getRequestHost,
  getRequestUrl,
  setResponseHeader,
} from '@tanstack/react-start/server';
import { ANALYTICS_HEADER } from '../../csp.mjs';
import { HEADING_FACES } from '../features/store/heading-fonts';
import { apiBaseUrl, buildApiRequest, forwardClientAddress } from './api';

/** Contract: `Storefront` in packages/contracts (apps/api/openapi.json). */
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
  /** Heading face from the curated list; absent or null is Inter. */
  headingFont?: HeadingFont | null;
  /** One-line promo bar, e.g. "Cash on delivery across Nepal". */
  promo: string | null;
  categories: StoreLink[];
  footerLinks?: StoreLink[];
  appearance?: Appearance;
  contact: { phone: string | null; email: string | null };
  /** The published text pages, for the footer. */
  pages?: StoreLink[];
  /** Third-party analytics the merchant set up; loaded only after consent. */
  analytics?: Analytics;
  social: StoreLink[];
  returnsUrl: string | null;
  /** This store's own `https://host`, for absolute canonical links. */
  origin?: string;
  /** True only for the development fallback when the API is not running. */
  sample?: boolean;
}

export interface Analytics {
  gaMeasurementId: string | null;
  metaPixelId: string | null;
}

/** The ids end up in third-party script addresses, so their shape is checked again here. */
function analyticsOf(v: unknown): Analytics {
  const r = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  const match = (x: unknown, shape: RegExp) => (typeof x === 'string' && shape.test(x) ? x : null);
  return {
    gaMeasurementId: match(r.gaMeasurementId, /^G-[A-Z0-9]{4,20}$/),
    metaPixelId: match(r.metaPixelId, /^[0-9]{5,20}$/),
  };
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

const headingFontOf = (v: unknown): HeadingFont | null =>
  typeof v === 'string' && Object.hasOwn(HEADING_FACES, v) ? (v as HeadingFont) : null;

const oneOf = <T extends string>(v: unknown, all: readonly T[], fallback: T): T =>
  all.includes(v as T) ? (v as T) : fallback;
const colourOf = (v: unknown): string | null =>
  typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : null;

/** The merchant's look, with anything unknown replaced by the standard. */
function appearanceOf(v: unknown): Appearance {
  const r = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  return {
    layout: oneOf(r.layout, ['standard', 'compact', 'roomy'], 'standard'),
    sections: oneOf(r.sections, ['plain', 'banded', 'lined'], 'plain'),
    pageColor: colourOf(r.pageColor),
    highlightColor: colourOf(r.highlightColor),
  };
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
    headingFont: headingFontOf(r.headingFont),
    promo: str(r.promo, 160),
    categories: links(r.categories, 8),
    footerLinks: links(r.footerLinks),
    appearance: appearanceOf(r.appearance),
    contact: { phone: str(contact.phone, 30), email: str(contact.email, 254) },
    pages: links(r.pages, 5),
    analytics: analyticsOf(r.analytics),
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
    forwardClientAddress(headers);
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
    // Not a store of this install. In development: run `bun run db:seed` (shop.localhost).
    if (res.status === 404) return { status: 'not-found' };
    if (!res.ok) return { status: 'unavailable' };
    const store = parseStorefront(await res.json().catch(() => null));
    // During a server render this is the page's own request, so server.mjs can widen its CSP.
    // Never for an order page: its address holds the access token.
    const wanted = [
      store?.analytics?.gaMeasurementId && 'ga',
      store?.analytics?.metaPixelId && 'meta',
    ].filter(Boolean);
    if (wanted.length > 0 && !getRequestUrl().pathname.startsWith('/orders/')) {
      setResponseHeader(ANALYTICS_HEADER, wanted.join(' '));
    }
    return store
      ? { status: 'ok', store: { ...store, origin: `https://${host}` } }
      : { status: 'unavailable' };
  },
);
