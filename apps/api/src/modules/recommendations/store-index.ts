import { Injectable } from '@nestjs/common';
import { CatalogService } from '../catalog/index.js';
import { RECOMMENDATION_CONFIG as CONFIG } from './config.js';
import { wordsOf, type ProductFeatures } from './interests.js';

/** A store's published products, ready to compare and to find by slug, variant or category. */
export interface StoreIndex {
  /** Newest first. */
  products: readonly ProductFeatures[];
  byId: ReadonlyMap<string, ProductFeatures>;
  bySlug: ReadonlyMap<string, ProductFeatures>;
  byVariant: ReadonlyMap<string, ProductFeatures>;
  /** Newest first; a product is also under the parents of its categories. */
  byCategory: ReadonlyMap<string, readonly ProductFeatures[]>;
  byBrand: ReadonlyMap<string, readonly ProductFeatures[]>;
  categoryBySlug: ReadonlyMap<string, string>;
  /** Category id to its name, and to the words of it. */
  categoryNames: ReadonlyMap<string, string>;
  categoryWords: ReadonlyMap<string, readonly string[]>;
  /** The brand as the shop writes it. */
  brandNames: ReadonlyMap<string, string>;
}

type Source = Awaited<ReturnType<CatalogService['publishedIndex']>>;

@Injectable()
export class StoreIndexes {
  /** The catalog hands out the same object until it changes; this dies with it. */
  private readonly built = new WeakMap<Source, StoreIndex>();

  constructor(private readonly catalog: CatalogService) {}

  async of(tenantId: string): Promise<StoreIndex> {
    const source = await this.catalog.publishedIndex(tenantId, CONFIG.maxProducts);
    let index = this.built.get(source);
    if (!index) this.built.set(source, (index = build(source)));
    return index;
  }
}

export function build({ products, categories }: Source): StoreIndex {
  const published = new Map(categories.map((c) => [c.id, c]));
  const byCategory = new Map<string, ProductFeatures[]>();
  const byBrand = new Map<string, ProductFeatures[]>();
  const brandNames = new Map<string, string>();
  const push = (map: Map<string, ProductFeatures[]>, key: string, p: ProductFeatures) => {
    const list = map.get(key);
    if (list) list.push(p);
    else map.set(key, [p]);
  };
  const features = products.map((p): ProductFeatures => {
    const own = p.categoryIds.filter((id) => published.has(id));
    const parents = own
      .map((id) => published.get(id)!.parentId)
      .filter((id): id is string => id !== null && published.has(id));
    // A subcategory says more than the category above it.
    own.sort((a, b) => Number(parents.includes(a)) - Number(parents.includes(b)));
    const brand = p.brand?.trim().toLowerCase() || null;
    const feature: ProductFeatures = {
      id: p.id,
      title: p.title,
      words: wordsOf(p.title),
      brand,
      categoryIds: [...new Set([...own, ...parents])],
      parentIds: [...new Set(parents)],
      options: p.options.map((o) => o.toLowerCase()),
      price: p.price,
      publishedAt: p.publishedAt.getTime(),
      variantIds: p.variantIds,
    };
    for (const id of feature.categoryIds) push(byCategory, id, feature);
    if (brand) {
      push(byBrand, brand, feature);
      if (!brandNames.has(brand)) brandNames.set(brand, p.brand!.trim());
    }
    return feature;
  });
  return {
    products: features,
    byId: new Map(features.map((f) => [f.id, f])),
    bySlug: new Map(products.map((p, i) => [p.slug, features[i]!])),
    byVariant: new Map(features.flatMap((f) => f.variantIds.map((v) => [v, f] as const))),
    byCategory,
    byBrand,
    categoryBySlug: new Map(categories.map((c) => [c.slug, c.id])),
    categoryNames: new Map(categories.map((c) => [c.id, c.name])),
    categoryWords: new Map(categories.map((c) => [c.id, wordsOf(c.name)])),
    brandNames,
  };
}
