/** Search and sharing tags of a product page: Open Graph, Twitter and schema.org JSON-LD. */
import type { StoreImage, StoreProduct } from '@storeforge/contracts';

/** `1250050` paisa is `12500.50`: the form search engines read, whatever the currency. */
export function decimalPrice({ amount, currency }: { amount: number; currency: string }): string {
  const digits =
    new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2;
  return (amount / 10 ** digits).toFixed(digits);
}

/** The largest WebP, which every sharing crawler reads. */
function pictureOf(image: StoreImage, origin: string): string | undefined {
  const [best] = image.files.filter((f) => f.format === 'webp').sort((a, b) => b.width - a.width);
  return best ? `${origin}${best.url}` : undefined;
}

export function productJsonLd(product: StoreProduct, origin: string, url: string) {
  const prices = product.variants.map((v) => v.price).sort((a, b) => a.amount - b.amount);
  const low = prices[0]!;
  const high = prices.at(-1)!;
  const availability = `https://schema.org/${
    product.variants.some((v) => v.inStock) ? 'InStock' : 'OutOfStock'
  }`;
  const images = product.images.flatMap((i) => pictureOf(i, origin) ?? []);
  const rating = product.reviews.summary;
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.title,
    url,
    ...(product.description ? { description: product.description } : {}),
    ...(images.length ? { image: images } : {}),
    ...(product.brand ? { brand: { '@type': 'Brand', name: product.brand } } : {}),
    ...(product.specifications?.length
      ? {
          additionalProperty: product.specifications.map((s) => ({
            '@type': 'PropertyValue',
            name: s.name,
            value: s.value,
          })),
        }
      : {}),
    ...(rating
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: rating.average,
            reviewCount: rating.count,
          },
        }
      : {}),
    offers:
      low.amount === high.amount
        ? {
            '@type': 'Offer',
            url,
            price: decimalPrice(low),
            priceCurrency: low.currency,
            availability,
          }
        : {
            '@type': 'AggregateOffer',
            lowPrice: decimalPrice(low),
            highPrice: decimalPrice(high),
            priceCurrency: low.currency,
            offerCount: product.variants.length,
            availability,
          },
  };
}

/** The JSON goes inside a script element, so no text of the merchant's may close it. */
export const scriptJson = (value: unknown): string =>
  JSON.stringify(value).replace(/</g, '\\u003c');

export function productHead(product: StoreProduct, origin: string, url: string) {
  const title = product.seoTitle ?? product.title;
  const description = product.seoDescription ?? product.description?.slice(0, 160);
  const image = product.images[0] && pictureOf(product.images[0], origin);
  const price = product.variants.reduce((a, b) => (b.price.amount < a.price.amount ? b : a)).price;
  return {
    meta: [
      { title },
      ...(description
        ? [
            { name: 'description', content: description },
            { property: 'og:description', content: description },
          ]
        : []),
      { property: 'og:type', content: 'product' },
      { property: 'og:title', content: title },
      { property: 'og:url', content: url },
      { property: 'product:price:amount', content: decimalPrice(price) },
      { property: 'product:price:currency', content: price.currency },
      ...(image
        ? [
            { property: 'og:image', content: image },
            { name: 'twitter:card', content: 'summary_large_image' },
          ]
        : []),
    ],
    scripts: [
      { type: 'application/ld+json', children: scriptJson(productJsonLd(product, origin, url)) },
    ],
  };
}
