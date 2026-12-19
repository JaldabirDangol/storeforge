import { Inject, Injectable } from '@nestjs/common';
import { MAX_HEADER_CATEGORIES, type StoreLink } from '@storeforge/contracts';
import { category, createTenantDb, product, productImage, type TenantDb } from '@storeforge/db';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type pg from 'pg';
import { PG_POOL } from '../../platform/db/index.js';
import { imageFileName, storeImagePath } from './image-store.js';

/**
 * Public facade of the catalog module: what other modules may ask of it. They never import its
 * tables or its other services (docs/architecture/modules.md).
 */
@Injectable()
export class CatalogService {
  private readonly tenantDb: TenantDb;

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
    this.tenantDb = createTenantDb(pool);
  }

  /**
   * The links of the storefront header: published top-level categories in their set order (then
   * by name), at most eight. `href` is the same-host category page, `/c/{slug}`.
   */
  async headerCategories(tenantId: string): Promise<StoreLink[]> {
    const rows = await this.tenantDb.run({ tenantId }, (tx) =>
      tx
        .select({ name: category.name, slug: category.slug })
        .from(category)
        .where(and(eq(category.published, true), isNull(category.parentId)))
        .orderBy(asc(category.position), asc(category.name), asc(category.id))
        .limit(MAX_HEADER_CATEGORIES),
    );
    return rows.map((r) => ({ label: r.name, href: `/c/${r.slug}` }));
  }

  /**
   * The pictures of published products, for the storefront: per product id, the images in
   * gallery order with their files as same-host paths (`/api/v1/store/media/...`) ready for a
   * `srcset`. Products that are not published have no entry.
   */
  async publishedImages(
    tenantId: string,
    productIds: readonly string[],
  ): Promise<Map<string, PublishedImage[]>> {
    const out = new Map<string, PublishedImage[]>();
    if (productIds.length === 0) return out;
    const rows = await this.tenantDb.run({ tenantId }, (tx) =>
      tx
        .select({ image: productImage })
        .from(productImage)
        .innerJoin(
          product,
          and(eq(product.tenantId, productImage.tenantId), eq(product.id, productImage.productId)),
        )
        .where(
          and(inArray(productImage.productId, [...productIds]), eq(product.status, 'published')),
        )
        .orderBy(asc(productImage.position), asc(productImage.id)),
    );
    for (const { image } of rows) {
      const list = out.get(image.productId) ?? [];
      list.push({
        altText: image.altText,
        width: image.width,
        height: image.height,
        files: image.variants.map((v) => ({
          width: v.width,
          height: v.height,
          format: v.format,
          url: storeImagePath(image.assetKey, imageFileName(v.width, v.format)),
        })),
      });
      out.set(image.productId, list);
    }
    return out;
  }
}

/** A published product's picture as the storefront needs it. */
export interface PublishedImage {
  altText: string | null;
  width: number;
  height: number;
  files: { width: number; height: number; format: 'webp' | 'avif'; url: string }[];
}
