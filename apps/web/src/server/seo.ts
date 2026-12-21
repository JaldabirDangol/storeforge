/** `sitemap.xml` and `robots.txt` of one store host. */
import type { StoreSitemap } from '@storeforge/contracts';
import { storeGet } from './store-pages';

const XML: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};
const escapeXml = (s: string) => s.replace(/[&<>"']/g, (c) => XML[c]!);

export function sitemapXml(origin: string, map: StoreSitemap): string {
  const url = (path: string, updatedAt?: string) =>
    `<url><loc>${escapeXml(origin + path)}</loc>${
      updatedAt ? `<lastmod>${escapeXml(updatedAt)}</lastmod>` : ''
    }</url>`;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    url('/'),
    ...map.categories.map((c) => url(`/c/${encodeURIComponent(c.slug)}`, c.updatedAt)),
    ...(map.collections ?? []).map((c) =>
      url(`/collections/${encodeURIComponent(c.slug)}`, c.updatedAt),
    ),
    ...(map.pages ?? []).map((p) => url(`/pages/${encodeURIComponent(p.slug)}`, p.updatedAt)),
    ...map.products.map((p) => url(`/p/${encodeURIComponent(p.slug)}`, p.updatedAt)),
    '</urlset>',
  ].join('\n');
}

export const robotsTxt = (origin: string): string =>
  [
    'User-agent: *',
    'Disallow: /cart',
    'Disallow: /checkout',
    'Disallow: /orders',
    'Disallow: /account',
    'Disallow: /search',
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ].join('\n');

/**
 * Answers for the store of `host` only: the API says whether the host is a store (and which),
 * so the dashboard host and unknown hosts get 404.
 */
export async function seoResponse(
  file: 'sitemap' | 'robots',
  host: string,
  protocol: string,
): Promise<Response> {
  const result = await storeGet<StoreSitemap>('/sitemap', host);
  if (result.status !== 'ok') {
    const status = result.status === 'not-found' ? 404 : 503;
    return new Response(status === 404 ? 'Not found' : 'Unavailable', { status });
  }
  const origin = `${protocol}://${host}`;
  return new Response(file === 'sitemap' ? sitemapXml(origin, result.data) : robotsTxt(origin), {
    headers: {
      'content-type': `${file === 'sitemap' ? 'application/xml' : 'text/plain'}; charset=utf-8`,
      'cache-control': 'public, max-age=3600',
    },
  });
}
