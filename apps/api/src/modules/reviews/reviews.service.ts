import { Inject, Injectable } from '@nestjs/common';
import {
  STORE_REVIEW_LIMIT,
  type AdminReview,
  type AdminReviewListQuery,
  type AdminReviewPage,
  type MyReview,
  type ReviewSummary,
  type ReviewWrite,
  type StoreProductReviews,
} from '@storeforge/contracts';
import {
  auditLog,
  createTenantDb,
  product,
  productReview,
  productVariant,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type pg from 'pg';
import { z } from 'zod';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { ProblemException, buildPage, cursorCodec } from '../../platform/http/index.js';
import type { Shopper } from '../customers/index.js';
import { deliveredPurchase } from '../orders/index.js';

const codec = cursorCodec('admin.reviews', z.tuple([z.iso.datetime(), z.uuid()]));

const notFound = () => new ProblemException({ status: 404, code: 'NOT_FOUND', title: 'Not Found' });

const average = sql<number>`round(avg(${productReview.rating}), 1)::float8`;
const count = sql<number>`count(*)::int`;

const adminColumns = {
  id: productReview.id,
  rating: productReview.rating,
  title: productReview.title,
  body: productReview.body,
  authorName: productReview.authorName,
  variantLabel: productReview.variantLabel,
  createdAt: productReview.createdAt,
  hiddenAt: productReview.hiddenAt,
  productTitle: product.title,
  productSlug: product.slug,
};

type AdminRow = Omit<AdminReview, 'createdAt' | 'hidden'> & {
  createdAt: Date;
  hiddenAt: Date | null;
};

const toAdmin = ({ createdAt, hiddenAt, ...row }: AdminRow): AdminReview => ({
  ...row,
  createdAt: createdAt.toISOString(),
  hidden: hiddenAt !== null,
});

@Injectable()
export class ReviewsService {
  private readonly tenantDb: TenantDb;

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
    this.tenantDb = createTenantDb(pool);
  }

  /** The visible reviews of one product, for its page. */
  forProduct(tenantId: string, productId: string): Promise<StoreProductReviews> {
    return this.tenantDb.run({ tenantId }, async (tx) => {
      const visible = and(eq(productReview.productId, productId), isNull(productReview.hiddenAt));
      const grouped = await tx
        .select({ rating: productReview.rating, n: count })
        .from(productReview)
        .where(visible)
        .groupBy(productReview.rating);
      const stars = [1, 2, 3, 4, 5].map((r) => grouped.find((g) => g.rating === r)?.n ?? 0);
      const total = stars.reduce((a, b) => a + b, 0);
      const latest = await tx
        .select()
        .from(productReview)
        .where(visible)
        .orderBy(desc(productReview.createdAt), desc(productReview.id))
        .limit(STORE_REVIEW_LIMIT);
      return {
        summary:
          total === 0
            ? null
            : {
                average:
                  Math.round((stars.reduce((a, n, i) => a + n * (i + 1), 0) / total) * 10) / 10,
                count: total,
              },
        stars,
        latest: latest.map((r) => ({
          rating: r.rating,
          title: r.title,
          body: r.body,
          authorName: r.authorName,
          variantLabel: r.variantLabel,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    });
  }

  /** Average and count per product, for product cards. */
  summaries(tenantId: string, productIds: readonly string[]): Promise<Map<string, ReviewSummary>> {
    if (productIds.length === 0) return Promise.resolve(new Map());
    return this.tenantDb.run({ tenantId }, async (tx) => {
      const rows = await tx
        .select({ productId: productReview.productId, average, count })
        .from(productReview)
        .where(
          and(inArray(productReview.productId, [...productIds]), isNull(productReview.hiddenAt)),
        )
        .groupBy(productReview.productId);
      return new Map(rows.map(({ productId, ...summary }) => [productId, summary]));
    });
  }

  mine(shopper: Shopper, slug: string): Promise<MyReview> {
    return this.tenantDb.run({ tenantId: shopper.tenantId }, async (tx) => {
      const { productId, bought } = await this.purchase(tx, shopper.customerId, slug);
      const own = await this.own(tx, productId, shopper.customerId);
      return {
        canReview: bought !== undefined,
        review: own
          ? {
              rating: own.rating,
              title: own.title,
              body: own.body,
              authorName: own.authorName,
              hidden: own.hiddenAt !== null,
            }
          : null,
      };
    });
  }

  /** Writes or rewrites the shopper's review. A hidden review stays hidden. */
  save(shopper: Shopper, slug: string, input: ReviewWrite): Promise<MyReview> {
    const { tenantId, customerId } = shopper;
    return this.tenantDb.run({ tenantId }, async (tx) => {
      const { productId, bought } = await this.purchase(tx, customerId, slug);
      if (!bought) {
        throw new ProblemException({
          status: 403,
          code: 'NOT_PURCHASED',
          title: 'Only buyers can review',
          detail: 'You can review this product once an order with it has been delivered to you.',
        });
      }
      const [row] = await tx
        .insert(productReview)
        .values({ tenantId, productId, customerId, variantLabel: bought.variantLabel, ...input })
        .onConflictDoUpdate({
          target: [productReview.tenantId, productReview.productId, productReview.customerId],
          set: { ...input, variantLabel: bought.variantLabel },
        })
        .returning({ hiddenAt: productReview.hiddenAt });
      return { canReview: true, review: { ...input, hidden: row!.hiddenAt !== null } };
    });
  }

  list(ctx: TenantContextOf, query: AdminReviewListQuery): Promise<AdminReviewPage> {
    return this.tenantDb.run({ tenantId: ctx.tenantId }, async (tx) => {
      const after = codec.decode(query.cursor);
      const rows = await tx
        .select(adminColumns)
        .from(productReview)
        .innerJoin(product, eq(product.id, productReview.productId))
        .where(
          after
            ? sql`(${productReview.createdAt}, ${productReview.id}) < (${after[0]}::timestamptz, ${after[1]}::uuid)`
            : undefined,
        )
        .orderBy(desc(productReview.createdAt), desc(productReview.id))
        .limit(query.limit + 1);
      const built = buildPage(rows, query.limit, (r) => [r.createdAt.toISOString(), r.id], codec);
      return { data: built.data.map(toAdmin), page: built.page };
    });
  }

  moderate(ctx: TenantContextOf, id: string, hidden: boolean): Promise<AdminReview> {
    return this.tenantDb.run({ tenantId: ctx.tenantId }, async (tx) => {
      const changed = await tx
        .update(productReview)
        .set({ hiddenAt: hidden ? new Date() : null })
        .where(eq(productReview.id, id))
        .returning({ id: productReview.id });
      if (changed.length === 0) throw notFound();
      await tx.insert(auditLog).values({
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: hidden ? 'review.hide' : 'review.show',
        entityType: 'product_review',
        entityId: id,
        data: {},
      });
      const [row] = await tx
        .select(adminColumns)
        .from(productReview)
        .innerJoin(product, eq(product.id, productReview.productId))
        .where(eq(productReview.id, id));
      return toAdmin(row!);
    });
  }

  private async purchase(tx: TenantTx, customerId: string, slug: string) {
    const [found] = await tx
      .select({ id: product.id })
      .from(product)
      .where(and(eq(product.slug, slug), eq(product.status, 'published')));
    if (!found) throw notFound();
    const variants = await tx
      .select({ id: productVariant.id })
      .from(productVariant)
      .where(eq(productVariant.productId, found.id));
    const bought = await deliveredPurchase(
      tx,
      customerId,
      variants.map((v) => v.id),
    );
    return { productId: found.id, bought };
  }

  private async own(tx: TenantTx, productId: string, customerId: string) {
    const [row] = await tx
      .select()
      .from(productReview)
      .where(and(eq(productReview.productId, productId), eq(productReview.customerId, customerId)));
    return row;
  }
}
