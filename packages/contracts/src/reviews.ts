import { z } from 'zod';
import { Slug } from './catalog.js';
import { PageInfo, PageQuery } from './pagination.js';

/** Product reviews: only shoppers who received the product write them; staff can hide one. */

/** How many of a product's newest reviews its page carries. */
export const STORE_REVIEW_LIMIT = 20;

const text = (max: number) => z.string().trim().min(1).max(max);
const rating = z.number().int().min(1).max(5);

export const MAX_REVIEW_PHOTOS = 4;

export const ReviewSummary = z
  .object({ average: z.number().min(1).max(5), count: z.number().int().min(1) })
  .meta({ id: 'ReviewSummary' });
export type ReviewSummary = z.infer<typeof ReviewSummary>;

export const StoreReview = z
  .object({
    rating,
    title: z.string(),
    body: z.string(),
    authorName: z.string(),
    variantLabel: z.string().nullable(),
    createdAt: z.iso.datetime(),
    /** Image paths the reader may open, oldest first. */
    photos: z.array(z.string()),
  })
  .meta({ id: 'StoreReview' });
export type StoreReview = z.infer<typeof StoreReview>;

export const StoreProductReviews = z
  .object({
    summary: ReviewSummary.nullable(),
    /** How many reviews give 1, 2, 3, 4 and 5 stars, in that order. */
    stars: z.array(z.number().int().min(0)).length(5),
    latest: z.array(StoreReview).max(STORE_REVIEW_LIMIT),
  })
  .meta({ id: 'StoreProductReviews' });
export type StoreProductReviews = z.infer<typeof StoreProductReviews>;

export const ReviewWrite = z
  .object({ rating, title: text(120), body: text(2000), authorName: text(60) })
  .meta({ id: 'ReviewWrite' });
export type ReviewWrite = z.infer<typeof ReviewWrite>;

/** What the signed-in shopper may do on one product. */
export const MyReview = z
  .object({
    canReview: z.boolean(),
    review: ReviewWrite.extend({
      hidden: z.boolean(),
      photos: z.array(z.object({ id: z.uuid(), url: z.string() })),
    }).nullable(),
  })
  .meta({ id: 'MyReview' });
export type MyReview = z.infer<typeof MyReview>;

export const AdminReview = StoreReview.extend({
  id: z.uuid(),
  productTitle: z.string(),
  productSlug: Slug,
  hidden: z.boolean(),
}).meta({ id: 'AdminReview' });
export type AdminReview = z.infer<typeof AdminReview>;

export const AdminReviewListQuery = PageQuery;
export type AdminReviewListQuery = z.infer<typeof AdminReviewListQuery>;

export const AdminReviewPage = z
  .object({ data: z.array(AdminReview), page: PageInfo })
  .meta({ id: 'AdminReviewPage' });
export type AdminReviewPage = z.infer<typeof AdminReviewPage>;

export const ReviewModeration = z.object({ hidden: z.boolean() }).meta({ id: 'ReviewModeration' });
export type ReviewModeration = z.infer<typeof ReviewModeration>;
