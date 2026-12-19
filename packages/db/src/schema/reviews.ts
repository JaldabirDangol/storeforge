import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { uuidv7 } from '../uuidv7.js';
import { product } from './catalog.js';
import { customer } from './customers.js';
import { tenantTable } from './tenant-table.js';

/** A shopper's review of a product they received. One per shopper and product. */
export const productReview = tenantTable(
  'product_review',
  {
    id: uuid('id')
      .notNull()
      .$defaultFn(() => uuidv7()),
    productId: uuid('product_id').notNull(),
    customerId: uuid('customer_id').notNull(),
    rating: smallint('rating').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    /** The name shown with the review, as the shopper gave it. */
    authorName: text('author_name').notNull(),
    /** What they bought, such as `M / Red`; null for a simple product. */
    variantLabel: text('variant_label'),
    /** Set while staff keep the review off the store. */
    hiddenAt: timestamp('hidden_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'product_review_pkey', columns: [t.tenantId, t.id] }),
    uniqueIndex('product_review_author_key').on(t.tenantId, t.productId, t.customerId),
    index('product_review_recent_idx').on(t.tenantId, t.createdAt, t.id),
    foreignKey({
      name: 'product_review_product_fk',
      columns: [t.tenantId, t.productId],
      foreignColumns: [product.tenantId, product.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'product_review_customer_fk',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customer.tenantId, customer.id],
    }).onDelete('cascade'),
    check('product_review_rating_check', sql`${t.rating} BETWEEN 1 AND 5`),
    check('product_review_title_check', sql`char_length(${t.title}) BETWEEN 1 AND 120`),
    check('product_review_body_check', sql`char_length(${t.body}) BETWEEN 1 AND 2000`),
    check('product_review_author_check', sql`char_length(${t.authorName}) BETWEEN 1 AND 60`),
  ],
);
