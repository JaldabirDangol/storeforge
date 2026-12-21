import { Inject, Injectable } from '@nestjs/common';
import { MAX_WISHLIST_ITEMS, type Wishlist } from '@storeforge/contracts';
import {
  createTenantDb,
  customer,
  wishlistItem,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type pg from 'pg';
import { PG_POOL } from '../../platform/db/index.js';
import { CatalogService } from '../catalog/index.js';
import * as problems from './problems.js';
import type { Shopper } from './shopper-sessions.service.js';

/** The account's wishlist. The API speaks in product slugs, the table keeps product ids. */
@Injectable()
export class WishlistService {
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly catalog: CatalogService,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  get(shopper: Shopper): Promise<Wishlist> {
    return this.tenantDb.run({ tenantId: shopper.tenantId }, (tx) => this.read(tx, shopper));
  }

  /**
   * Adds products, the first given counting as the newest. Ones already saved keep their place;
   * unknown and unpublished ones are ignored; beyond the limit the oldest are dropped.
   */
  add(shopper: Shopper, slugs: readonly string[]): Promise<Wishlist> {
    const { tenantId, customerId } = shopper;
    return this.tenantDb.run({ tenantId }, async (tx) => {
      const locked = await tx
        .select({ id: customer.id })
        .from(customer)
        .where(and(eq(customer.tenantId, tenantId), eq(customer.id, customerId)))
        .for('update');
      if (!locked[0]) throw problems.accountNotFound();
      const found = await this.catalog.productsBySlug(tx, slugs);
      const now = Date.now();
      const rows = [...new Set(slugs)].flatMap((slug, i) => {
        const product = found.get(slug);
        return product?.status === 'published'
          ? [{ tenantId, customerId, productId: product.id, createdAt: new Date(now - i) }]
          : [];
      });
      if (rows.length > 0) {
        await tx.insert(wishlistItem).values(rows).onConflictDoNothing();
        const all = await tx
          .select({ productId: wishlistItem.productId })
          .from(wishlistItem)
          .where(this.mine(shopper))
          .orderBy(desc(wishlistItem.createdAt), asc(wishlistItem.productId));
        const over = all.slice(MAX_WISHLIST_ITEMS).map((r) => r.productId);
        if (over.length > 0) {
          await tx
            .delete(wishlistItem)
            .where(and(this.mine(shopper), inArray(wishlistItem.productId, over)));
        }
      }
      return this.read(tx, shopper);
    });
  }

  /** Removing what is not on the list is not an error. */
  async remove(shopper: Shopper, slug: string): Promise<void> {
    await this.tenantDb.run({ tenantId: shopper.tenantId }, async (tx) => {
      const product = (await this.catalog.productsBySlug(tx, [slug])).get(slug);
      if (!product) return;
      await tx
        .delete(wishlistItem)
        .where(and(this.mine(shopper), eq(wishlistItem.productId, product.id)));
    });
  }

  private mine({ tenantId, customerId }: Shopper) {
    return and(eq(wishlistItem.tenantId, tenantId), eq(wishlistItem.customerId, customerId));
  }

  private async read(tx: TenantTx, shopper: Shopper): Promise<Wishlist> {
    const rows = await tx
      .select({ productId: wishlistItem.productId })
      .from(wishlistItem)
      .where(this.mine(shopper))
      .orderBy(desc(wishlistItem.createdAt), asc(wishlistItem.productId));
    const slugs = await this.catalog.publishedSlugs(
      tx,
      rows.map((r) => r.productId),
    );
    return { slugs: rows.flatMap((r) => slugs.get(r.productId) ?? []) };
  }
}
