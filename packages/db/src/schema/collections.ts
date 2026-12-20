import { sql } from 'drizzle-orm';
import {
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
import { product } from './catalog.js';
import { tenantTable } from './tenant-table.js';

/** A hand-picked group of products, such as "Winter picks". */
export const collection = tenantTable(
  'collection',
  {
    id: uuid('id').notNull(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description'),
    published: boolean('published').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'collection_pkey', columns: [t.tenantId, t.id] }),
    uniqueIndex('collection_slug_key').on(t.tenantId, t.slug),
    check('collection_name_check', sql`char_length(${t.name}) BETWEEN 1 AND 80`),
    check(
      'collection_slug_check',
      sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(${t.slug}) <= 80`,
    ),
    check(
      'collection_description_check',
      sql`${t.description} IS NULL OR char_length(${t.description}) <= 500`,
    ),
  ],
);

export const collectionProduct = tenantTable(
  'collection_product',
  {
    collectionId: uuid('collection_id').notNull(),
    productId: uuid('product_id').notNull(),
    position: integer('position').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'collection_product_pkey',
      columns: [t.tenantId, t.collectionId, t.productId],
    }),
    index('collection_product_product_idx').on(t.tenantId, t.productId),
    foreignKey({
      name: 'collection_product_collection_fk',
      columns: [t.tenantId, t.collectionId],
      foreignColumns: [collection.tenantId, collection.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'collection_product_product_fk',
      columns: [t.tenantId, t.productId],
      foreignColumns: [product.tenantId, product.id],
    }).onDelete('cascade'),
  ],
);
