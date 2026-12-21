import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import {
  MAX_REVIEW_PHOTOS,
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
  reviewPhoto,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type pg from 'pg';
import { z } from 'zod';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { ProblemException, buildPage, cursorCodec } from '../../platform/http/index.js';
import {
  StorageService,
  discardFiles,
  photoKey,
  storePhoto,
  type StoredFile,
} from '../../platform/storage/index.js';
import { ShopperErasureHooks, type Shopper } from '../customers/index.js';
import { deliveredPurchase } from '../orders/index.js';

const REVIEW_PHOTOS = 'review-photos';

/** On the store host: only while the review is shown and its product published. */
const storePhotoPath = (assetKey: string, width: number) =>
  `/api/v1/store/review-photos/${assetKey}/w${width}.webp`;
/** On the dashboard host, hidden reviews included. */
const adminPhotoPath = (assetKey: string, width: number) =>
  `/api/v1/admin/reviews/photos/${assetKey}/w${width}.webp`;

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

type AdminRow = Omit<AdminReview, 'createdAt' | 'hidden' | 'photos'> & {
  createdAt: Date;
  hiddenAt: Date | null;
};

const toAdmin = ({ createdAt, hiddenAt, ...row }: AdminRow, photos: Photos): AdminReview => ({
  ...row,
  photos: (photos.get(row.id) ?? []).map((p) => adminPhotoPath(p.assetKey, p.width)),
  createdAt: createdAt.toISOString(),
  hidden: hiddenAt !== null,
});

type Photos = Map<string, (typeof reviewPhoto.$inferSelect)[]>;

/** The photos of some reviews, oldest first. */
async function photosOf(tx: TenantTx, reviewIds: string[]): Promise<Photos> {
  const rows = reviewIds.length
    ? await tx
        .select()
        .from(reviewPhoto)
        .where(inArray(reviewPhoto.reviewId, reviewIds))
        .orderBy(asc(reviewPhoto.createdAt), asc(reviewPhoto.id))
    : [];
  return Map.groupBy(rows, (r) => r.reviewId);
}

@Injectable()
export class ReviewsService implements OnModuleInit {
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly storage: StorageService,
    private readonly erasures: ShopperErasureHooks,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  onModuleInit(): void {
    // The rows go with the account (cascade); the files have to be removed by hand.
    this.erasures.register({
      check: () => Promise.resolve(),
      erase: async (tx, { tenantId, customerId }) => {
        const photos = await tx
          .select({ assetKey: reviewPhoto.assetKey, width: reviewPhoto.width })
          .from(reviewPhoto)
          .innerJoin(productReview, eq(productReview.id, reviewPhoto.reviewId))
          .where(eq(productReview.customerId, customerId));
        const keys = photos.map((p) => photoKey(tenantId, REVIEW_PHOTOS, p.assetKey, p.width));
        return () => discardFiles(this.storage, keys);
      },
    });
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
      const photos = await photosOf(
        tx,
        latest.map((r) => r.id),
      );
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
          photos: (photos.get(r.id) ?? []).map((p) => storePhotoPath(p.assetKey, p.width)),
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
      return this.myReview(tx, productId, shopper.customerId, bought !== undefined);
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
      await tx
        .insert(productReview)
        .values({ tenantId, productId, customerId, variantLabel: bought.variantLabel, ...input })
        .onConflictDoUpdate({
          target: [productReview.tenantId, productReview.productId, productReview.customerId],
          set: { ...input, variantLabel: bought.variantLabel },
        });
      return this.myReview(tx, productId, customerId, true);
    });
  }

  /** Adds one photo to the shopper's own review. */
  async addPhoto(shopper: Shopper, slug: string, upload: Buffer): Promise<MyReview> {
    const { tenantId, customerId } = shopper;
    const room = async (tx: TenantTx) => {
      const { productId, bought } = await this.purchase(tx, customerId, slug);
      // Locked, so two uploads cannot both take the last place.
      const own = await this.own(tx, productId, customerId, true);
      if (!own) throw notFound();
      const taken = (await photosOf(tx, [own.id])).get(own.id)?.length ?? 0;
      if (taken >= MAX_REVIEW_PHOTOS) {
        throw new ProblemException({
          status: 409,
          code: 'PHOTO_LIMIT_REACHED',
          title: 'The review already has the most photos allowed',
        });
      }
      return { productId, reviewId: own.id, canReview: bought !== undefined };
    };
    // Refuse before spending CPU on the picture.
    await this.tenantDb.run({ tenantId }, room);
    const photo = await storePhoto(this.storage, tenantId, REVIEW_PHOTOS, upload);
    try {
      return await this.tenantDb.run({ tenantId }, async (tx) => {
        const { productId, reviewId, canReview } = await room(tx);
        await tx.insert(reviewPhoto).values({ tenantId, reviewId, ...photo });
        return this.myReview(tx, productId, customerId, canReview);
      });
    } catch (err) {
      await discardFiles(this.storage, [
        photoKey(tenantId, REVIEW_PHOTOS, photo.assetKey, photo.width),
      ]);
      throw err;
    }
  }

  async removePhoto(shopper: Shopper, slug: string, photoId: string): Promise<MyReview> {
    const { tenantId, customerId } = shopper;
    const { result, key } = await this.tenantDb.run({ tenantId }, async (tx) => {
      const { productId, bought } = await this.purchase(tx, customerId, slug);
      const own = await this.own(tx, productId, customerId);
      const [gone] = own
        ? await tx
            .delete(reviewPhoto)
            .where(and(eq(reviewPhoto.id, photoId), eq(reviewPhoto.reviewId, own.id)))
            .returning()
        : [];
      if (!gone) throw notFound();
      return {
        result: await this.myReview(tx, productId, customerId, bought !== undefined),
        key: photoKey(tenantId, REVIEW_PHOTOS, gone.assetKey, gone.width),
      };
    });
    await discardFiles(this.storage, [key]);
    return result;
  }

  /** A photo file; `shownOnly` refuses hidden reviews and unpublished products. */
  async photo(
    tenantId: string,
    assetKey: string,
    file: string,
    shownOnly: boolean,
  ): Promise<StoredFile | null> {
    const [row] = await this.tenantDb.run({ tenantId }, (tx) =>
      tx
        .select({
          width: reviewPhoto.width,
          hiddenAt: productReview.hiddenAt,
          status: product.status,
        })
        .from(reviewPhoto)
        .innerJoin(productReview, eq(productReview.id, reviewPhoto.reviewId))
        .innerJoin(product, eq(product.id, productReview.productId))
        .where(eq(reviewPhoto.assetKey, assetKey)),
    );
    if (!row || file !== `w${row.width}.webp`) return null;
    if (shownOnly && (row.hiddenAt !== null || row.status !== 'published')) return null;
    return this.storage.open(photoKey(tenantId, REVIEW_PHOTOS, assetKey, row.width));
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
      const photos = await photosOf(
        tx,
        built.data.map((r) => r.id),
      );
      return { data: built.data.map((r) => toAdmin(r, photos)), page: built.page };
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
      return toAdmin(row!, await photosOf(tx, [id]));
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

  private async own(tx: TenantTx, productId: string, customerId: string, lock = false) {
    const query = tx
      .select()
      .from(productReview)
      .where(and(eq(productReview.productId, productId), eq(productReview.customerId, customerId)));
    const [row] = await (lock ? query.for('update') : query);
    return row;
  }

  private async myReview(
    tx: TenantTx,
    productId: string,
    customerId: string,
    canReview: boolean,
  ): Promise<MyReview> {
    const own = await this.own(tx, productId, customerId);
    if (!own) return { canReview, review: null };
    const photos = (await photosOf(tx, [own.id])).get(own.id) ?? [];
    return {
      canReview,
      review: {
        rating: own.rating,
        title: own.title,
        body: own.body,
        authorName: own.authorName,
        hidden: own.hiddenAt !== null,
        photos: photos.map((p) => ({ id: p.id, url: storePhotoPath(p.assetKey, p.width) })),
      },
    };
  }
}
