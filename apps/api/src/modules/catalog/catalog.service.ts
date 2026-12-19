import { Inject, Injectable } from '@nestjs/common';
import { MAX_HEADER_CATEGORIES, type StoreLink } from '@storeforge/contracts';
import { category, createTenantDb, type TenantDb } from '@storeforge/db';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type pg from 'pg';
import { PG_POOL } from '../../platform/db/index.js';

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
}
