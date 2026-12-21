import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { uuidv7 } from '../uuidv7.js';
import { product } from './catalog.js';
import { order, orderLine } from './orders.js';
import { productReview } from './reviews.js';
import { tenantTable } from './tenant-table.js';

/**
 * Returns of delivered items, and the photos shoppers attach to returns and reviews. A return
 * record is part of the shop's accounts and is never deleted; its photos and the shopper's own
 * words are removed when the account is.
 */

export const RETURN_STATUSES = [
  'requested',
  'approved',
  'rejected',
  'cancelled',
  'received',
  'completed',
] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];
/** Returns that still wait for somebody. */
export const OPEN_RETURN_STATUSES = ['requested', 'approved', 'received'] as const;
export const RETURN_REASONS = [
  'damaged',
  'wrong_item',
  'not_as_described',
  'changed_mind',
  'other',
] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];
export const RETURN_DISPOSITIONS = ['restock', 'write_off'] as const;
export type ReturnDisposition = (typeof RETURN_DISPOSITIONS)[number];

const list = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(', '));
const id = () =>
  uuid('id')
    .notNull()
    .$defaultFn(() => uuidv7());
const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const createdAt = () => at('created_at').notNull().defaultNow();

/** One row per store, created on the first save. No row means returns are off. */
export const returnPolicy = tenantTable(
  'return_policy',
  {
    enabled: boolean('enabled').notNull().default(false),
    /** Days after delivery in which a return can be asked for. */
    windowDays: integer('window_days').notNull().default(7),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'return_policy_pkey', columns: [t.tenantId] }),
    check('return_policy_window_check', sql`${t.windowDays} BETWEEN 1 AND 365`),
  ],
);

/**
 * Products that cannot be returned. The answer at the time of purchase is copied to
 * `order_line.returnable` by a database trigger, so a later change does not reach past orders.
 */
export const returnExclusion = tenantTable(
  'return_exclusion',
  { productId: uuid('product_id').notNull() },
  (t) => [
    primaryKey({ name: 'return_exclusion_pkey', columns: [t.tenantId, t.productId] }),
    foreignKey({
      name: 'return_exclusion_product_fk',
      columns: [t.tenantId, t.productId],
      foreignColumns: [product.tenantId, product.id],
    }).onDelete('cascade'),
  ],
);

export const returnRequest = tenantTable(
  'return_request',
  {
    id: id(),
    orderId: uuid('order_id').notNull(),
    status: text('status').$type<ReturnStatus>().notNull().default('requested'),
    reason: text('reason').$type<ReturnReason>().notNull(),
    /** The shopper's own words. */
    details: text('details'),
    /** What staff tell the shopper about their decision; mailed to them. */
    decisionNote: text('decision_note'),
    /** What was paid for the returned units, after their share of the discount; no delivery. */
    itemsAmount: bigint('items_amount', { mode: 'number' }).notNull(),
    createdAt: createdAt(),
    decidedAt: at('decided_at'),
    decidedByUserId: uuid('decided_by_user_id'),
    receivedAt: at('received_at'),
    completedAt: at('completed_at'),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'return_request_pkey', columns: [t.tenantId, t.id] }),
    index('return_request_order_idx').on(t.tenantId, t.orderId),
    index('return_request_recent_idx').on(t.tenantId, t.createdAt, t.id),
    // One return waits for an answer at a time, so a repeated submit cannot make two.
    uniqueIndex('return_request_pending_key')
      .on(t.tenantId, t.orderId)
      .where(sql`${t.status} = 'requested'`),
    foreignKey({
      name: 'return_request_order_fk',
      columns: [t.tenantId, t.orderId],
      foreignColumns: [order.tenantId, order.id],
    }),
    check('return_request_status_check', sql`${t.status} IN (${list(RETURN_STATUSES)})`),
    check('return_request_reason_check', sql`${t.reason} IN (${list(RETURN_REASONS)})`),
    check(
      'return_request_text_check',
      sql`char_length(coalesce(${t.details}, '-')) BETWEEN 1 AND 1000 AND char_length(coalesce(${t.decisionNote}, '-')) BETWEEN 1 AND 500`,
    ),
    check('return_request_amount_check', sql`${t.itemsAmount} >= 0`),
  ],
);

export const returnItem = tenantTable(
  'return_item',
  {
    id: id(),
    returnId: uuid('return_id').notNull(),
    orderLineId: uuid('order_line_id').notNull(),
    quantity: integer('quantity').notNull(),
    /** Set on receipt: back into stock, or written off. */
    disposition: text('disposition').$type<ReturnDisposition>(),
  },
  (t) => [
    primaryKey({ name: 'return_item_pkey', columns: [t.tenantId, t.id] }),
    uniqueIndex('return_item_line_key').on(t.tenantId, t.returnId, t.orderLineId),
    foreignKey({
      name: 'return_item_return_fk',
      columns: [t.tenantId, t.returnId],
      foreignColumns: [returnRequest.tenantId, returnRequest.id],
    }),
    foreignKey({
      name: 'return_item_line_fk',
      columns: [t.tenantId, t.orderLineId],
      foreignColumns: [orderLine.tenantId, orderLine.id],
    }),
    check('return_item_quantity_check', sql`${t.quantity} >= 1`),
    check(
      'return_item_disposition_check',
      sql`${t.disposition} IS NULL OR ${t.disposition} IN (${list(RETURN_DISPOSITIONS)})`,
    ),
  ],
);

/** A stored photo: one re-encoded WebP file under a random key. */
const photoColumns = () => ({
  id: id(),
  assetKey: text('asset_key').notNull(),
  width: integer('width').notNull(),
  height: integer('height').notNull(),
  createdAt: createdAt(),
});

export const returnPhoto = tenantTable(
  'return_photo',
  { ...photoColumns(), returnId: uuid('return_id').notNull() },
  (t) => [
    primaryKey({ name: 'return_photo_pkey', columns: [t.tenantId, t.id] }),
    index('return_photo_return_idx').on(t.tenantId, t.returnId),
    uniqueIndex('return_photo_asset_key').on(t.tenantId, t.assetKey),
    foreignKey({
      name: 'return_photo_return_fk',
      columns: [t.tenantId, t.returnId],
      foreignColumns: [returnRequest.tenantId, returnRequest.id],
    }),
    check('return_photo_asset_check', sql`${t.assetKey} ~ '^[0-9a-f]{32}$'`),
  ],
);

export const reviewPhoto = tenantTable(
  'review_photo',
  { ...photoColumns(), reviewId: uuid('review_id').notNull() },
  (t) => [
    primaryKey({ name: 'review_photo_pkey', columns: [t.tenantId, t.id] }),
    index('review_photo_review_idx').on(t.tenantId, t.reviewId),
    uniqueIndex('review_photo_asset_key').on(t.tenantId, t.assetKey),
    foreignKey({
      name: 'review_photo_review_fk',
      columns: [t.tenantId, t.reviewId],
      foreignColumns: [productReview.tenantId, productReview.id],
    }).onDelete('cascade'),
    check('review_photo_asset_check', sql`${t.assetKey} ~ '^[0-9a-f]{32}$'`),
  ],
);
