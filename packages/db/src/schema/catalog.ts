import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { uuidv7 } from '../uuidv7.js';
import { app } from './app.js';
import { tenantIsolationPolicy, tenantTable } from './tenant-table.js';

/**
 * The catalog (roadmap task 16, docs/architecture/database.md "Catalog"). Every table is a tenant
 * table: `tenant_id` leads every key and every foreign key between them is composite
 * `(tenant_id, x_id)`, so a row can never point at another tenant's row even if application
 * code is wrong. Primary keys are `(tenant_id, id)` with a UUIDv7 `id` made by the api.
 *
 * Timestamps are written by the api (millisecond precision) so keyset cursors can carry them
 * exactly; the column defaults are only a backstop.
 */

const id = () =>
  uuid('id')
    .notNull()
    .$defaultFn(() => uuidv7());
const createdAt = () =>
  timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow();
const updatedAt = () =>
  timestamp('updated_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

const SLUG_RE = sql.raw(`'^[a-z0-9]+(-[a-z0-9]+)*$'`);

export const PRODUCT_STATUSES = ['draft', 'published', 'archived'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

/** A grouping of products. Two levels at most (a category or a child of a top-level one). */
export const category = tenantTable(
  'category',
  {
    id: id(),
    parentId: uuid('parent_id'),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description'),
    /** Order among siblings, ascending; the storefront header uses it for the top level. */
    position: integer('position').notNull().default(0),
    published: boolean('published').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ name: 'category_pkey', columns: [t.tenantId, t.id] }),
    uniqueIndex('category_slug_key').on(t.tenantId, t.slug),
    index('category_parent_idx').on(t.tenantId, t.parentId, t.position),
    foreignKey({
      name: 'category_parent_fk',
      columns: [t.tenantId, t.parentId],
      foreignColumns: [t.tenantId, t.id],
    }),
    check('category_slug_check', sql`${t.slug} ~ ${SLUG_RE} AND char_length(${t.slug}) <= 80`),
    check('category_name_check', sql`char_length(${t.name}) BETWEEN 1 AND 120`),
    check(
      'category_description_check',
      sql`${t.description} IS NULL OR char_length(${t.description}) <= 2000`,
    ),
    check('category_parent_not_self_check', sql`${t.parentId} IS NULL OR ${t.parentId} <> ${t.id}`),
    check('category_position_check', sql`${t.position} BETWEEN 0 AND 100000`),
  ],
);

/**
 * A sellable item. Price, SKU and stock live on its variants: a simple product has exactly one
 * default variant. `archived` is the soft delete (orders keep snapshots, task 21); the slug of an
 * archived product stays reserved. `version` is the ETag, raised by every change to the product
 * or to its options, variants or categories.
 */
export const product = tenantTable(
  'product',
  {
    id: id(),
    title: text('title').notNull(),
    slug: text('slug').notNull(),
    /** Plain text. Rich text with sanitizing is not part of task 16. */
    description: text('description'),
    status: text('status').$type<ProductStatus>().notNull().default('draft'),
    /** The maker's name, for search and the brand filter. */
    brand: text('brand'),
    seoTitle: text('seo_title'),
    seoDescription: text('seo_description'),
    /** Name and value pairs shown on the product page, in the merchant's order. */
    specifications: jsonb('specifications')
      .$type<{ name: string; value: string }[]>()
      .notNull()
      .default([]),
    /** A YouTube or Vimeo link; the api checks the host. */
    videoUrl: text('video_url'),
    version: integer('version').notNull().default(1),
    publishedAt: timestamp('published_at', { withTimezone: true, mode: 'date' }),
    archivedAt: timestamp('archived_at', { withTimezone: true, mode: 'date' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ name: 'product_pkey', columns: [t.tenantId, t.id] }),
    uniqueIndex('product_slug_key').on(t.tenantId, t.slug),
    index('product_created_idx').on(t.tenantId, t.createdAt, t.id),
    index('product_status_idx').on(t.tenantId, t.status),
    // Storefront listings read the newest published products; without this every one sorts them all.
    index('product_published_idx')
      .on(t.tenantId, t.publishedAt, t.id)
      .where(sql`${t.status} = 'published'`),
    check('product_slug_check', sql`${t.slug} ~ ${SLUG_RE} AND char_length(${t.slug}) <= 80`),
    check('product_title_check', sql`char_length(${t.title}) BETWEEN 1 AND 200`),
    check(
      'product_description_check',
      sql`${t.description} IS NULL OR char_length(${t.description}) <= 10000`,
    ),
    check(
      'product_seo_check',
      sql`(${t.seoTitle} IS NULL OR char_length(${t.seoTitle}) <= 70)
        AND (${t.seoDescription} IS NULL OR char_length(${t.seoDescription}) <= 320)`,
    ),
    check(
      'product_specifications_check',
      sql`jsonb_typeof(${t.specifications}) = 'array' AND jsonb_array_length(${t.specifications}) <= 30`,
    ),
    check(
      'product_video_url_check',
      sql`${t.videoUrl} IS NULL OR (char_length(${t.videoUrl}) <= 300 AND ${t.videoUrl} ~ '^https://')`,
    ),
    check(
      'product_brand_check',
      sql`${t.brand} IS NULL OR char_length(${t.brand}) BETWEEN 1 AND 60`,
    ),
    check('product_status_check', sql`${t.status} IN ('draft', 'published', 'archived')`),
    check(
      'product_archived_check',
      sql`(${t.status} = 'archived') = (${t.archivedAt} IS NOT NULL)`,
    ),
    check('product_version_check', sql`${t.version} >= 1`),
  ],
);

/** An axis of choice on one product, such as Size or Colour. */
export const productOption = tenantTable(
  'product_option',
  {
    id: id(),
    productId: uuid('product_id').notNull(),
    name: text('name').notNull(),
    position: integer('position').notNull().default(0),
  },
  (t) => [
    primaryKey({ name: 'product_option_pkey', columns: [t.tenantId, t.id] }),
    uniqueIndex('product_option_name_key').on(t.tenantId, t.productId, t.name),
    // Lets variant_option_value prove that an option and a variant belong to the same product.
    uniqueIndex('product_option_product_key').on(t.tenantId, t.id, t.productId),
    foreignKey({
      name: 'product_option_product_fk',
      columns: [t.tenantId, t.productId],
      foreignColumns: [product.tenantId, product.id],
    }).onDelete('cascade'),
    check('product_option_name_check', sql`char_length(${t.name}) BETWEEN 1 AND 60`),
  ],
);

/** One choice of an option, such as M or Red. */
export const productOptionValue = tenantTable(
  'product_option_value',
  {
    id: id(),
    optionId: uuid('option_id').notNull(),
    value: text('value').notNull(),
    position: integer('position').notNull().default(0),
  },
  (t) => [
    primaryKey({ name: 'product_option_value_pkey', columns: [t.tenantId, t.id] }),
    uniqueIndex('product_option_value_key').on(t.tenantId, t.optionId, t.value),
    // Lets variant_option_value prove that a value belongs to the option it names.
    uniqueIndex('product_option_value_option_key').on(t.tenantId, t.id, t.optionId),
    foreignKey({
      name: 'product_option_value_option_fk',
      columns: [t.tenantId, t.optionId],
      foreignColumns: [productOption.tenantId, productOption.id],
    }).onDelete('cascade'),
    check('product_option_value_check', sql`char_length(${t.value}) BETWEEN 1 AND 60`),
  ],
);

/**
 * What is bought: a combination of option values (none for a simple product) with a SKU and a
 * price. Money is an integer in minor units (paisa for NPR) plus an ISO 4217 code, never a
 * float. `compare_at_amount` is the struck-through "was" price and must be above the price.
 * Stock belongs to inventory (task 18).
 */
export const productVariant = tenantTable(
  'product_variant',
  {
    id: id(),
    productId: uuid('product_id').notNull(),
    sku: text('sku'),
    priceAmount: bigint('price_amount', { mode: 'number' }).notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    compareAtAmount: bigint('compare_at_amount', { mode: 'number' }),
    /** What one unit costs the business, for profit reports; optional and never shown to shoppers. */
    costAmount: bigint('cost_amount', { mode: 'number' }),
    position: integer('position').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ name: 'product_variant_pkey', columns: [t.tenantId, t.id] }),
    // NULL skus never collide; a given sku is unique per business.
    uniqueIndex('product_variant_sku_key').on(t.tenantId, t.sku),
    uniqueIndex('product_variant_product_key').on(t.tenantId, t.id, t.productId),
    index('product_variant_product_idx').on(t.tenantId, t.productId, t.position),
    foreignKey({
      name: 'product_variant_product_fk',
      columns: [t.tenantId, t.productId],
      foreignColumns: [product.tenantId, product.id],
    }).onDelete('cascade'),
    check(
      'product_variant_sku_check',
      sql`${t.sku} IS NULL OR ${t.sku} ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$'`,
    ),
    check(
      'product_variant_price_check',
      sql`${t.priceAmount} BETWEEN 0 AND 9007199254740991
        AND (${t.compareAtAmount} IS NULL
             OR (${t.compareAtAmount} > ${t.priceAmount} AND ${t.compareAtAmount} <= 9007199254740991))`,
    ),
    check(
      'product_variant_cost_check',
      sql`${t.costAmount} IS NULL OR ${t.costAmount} BETWEEN 0 AND 9007199254740991`,
    ),
    check('product_variant_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
  ],
);

/** Which value of each option a variant has. One value per option per variant. */
export const variantOptionValue = tenantTable(
  'variant_option_value',
  {
    productId: uuid('product_id').notNull(),
    variantId: uuid('variant_id').notNull(),
    optionId: uuid('option_id').notNull(),
    optionValueId: uuid('option_value_id').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'variant_option_value_pkey',
      columns: [t.tenantId, t.variantId, t.optionId],
    }),
    index('variant_option_value_value_idx').on(t.tenantId, t.optionValueId),
    foreignKey({
      name: 'variant_option_value_variant_fk',
      columns: [t.tenantId, t.variantId, t.productId],
      foreignColumns: [productVariant.tenantId, productVariant.id, productVariant.productId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'variant_option_value_option_fk',
      columns: [t.tenantId, t.optionId, t.productId],
      foreignColumns: [productOption.tenantId, productOption.id, productOption.productId],
    }).onDelete('cascade'),
    // No cascade: a value in use cannot be deleted from under its variants.
    foreignKey({
      name: 'variant_option_value_value_fk',
      columns: [t.tenantId, t.optionValueId, t.optionId],
      foreignColumns: [
        productOptionValue.tenantId,
        productOptionValue.id,
        productOptionValue.optionId,
      ],
    }),
  ],
);

/** A product in a category. A product may be in several. */
export const productCategory = tenantTable(
  'product_category',
  {
    productId: uuid('product_id').notNull(),
    categoryId: uuid('category_id').notNull(),
  },
  (t) => [
    primaryKey({ name: 'product_category_pkey', columns: [t.tenantId, t.productId, t.categoryId] }),
    index('product_category_category_idx').on(t.tenantId, t.categoryId, t.productId),
    foreignKey({
      name: 'product_category_product_fk',
      columns: [t.tenantId, t.productId],
      foreignColumns: [product.tenantId, product.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'product_category_category_fk',
      columns: [t.tenantId, t.categoryId],
      foreignColumns: [category.tenantId, category.id],
    }).onDelete('cascade'),
  ],
);

export const IMAGE_SOURCE_FORMATS = ['jpeg', 'png', 'webp', 'avif'] as const;
export type ImageSourceFormat = (typeof IMAGE_SOURCE_FORMATS)[number];

/** One generated file of an image: a width in one output format. */
export interface ImageVariantFile {
  width: number;
  height: number;
  format: 'webp' | 'avif';
  bytes: number;
}

/**
 * A picture of a product (roadmap task 17). The files live in storage under `asset_key`, a random
 * server-made key that is also the public URL segment; the uploaded file name is never kept.
 * `variants` lists the generated widths and formats. `position` orders the gallery (the first
 * image is the product's main image). Deleting the product row cascades, but the files are
 * removed by the api, not by the database.
 */
export const productImage = tenantTable(
  'product_image',
  {
    id: id(),
    productId: uuid('product_id').notNull(),
    /** 32 hex characters from a CSPRNG. */
    assetKey: text('asset_key').notNull(),
    altText: text('alt_text'),
    position: integer('position').notNull().default(0),
    /** Pixel size of the largest generated file (after rotation by EXIF orientation). */
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    /** What the upload really was, from its magic bytes (never from its name or content type). */
    sourceFormat: text('source_format').$type<ImageSourceFormat>().notNull(),
    variants: jsonb('variants').$type<ImageVariantFile[]>().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ name: 'product_image_pkey', columns: [t.tenantId, t.id] }),
    uniqueIndex('product_image_asset_key').on(t.tenantId, t.assetKey),
    index('product_image_product_idx').on(t.tenantId, t.productId, t.position, t.id),
    foreignKey({
      name: 'product_image_product_fk',
      columns: [t.tenantId, t.productId],
      foreignColumns: [product.tenantId, product.id],
    }).onDelete('cascade'),
    check('product_image_asset_key_check', sql`${t.assetKey} ~ '^[0-9a-f]{32}$'`),
    check('product_image_alt_check', sql`${t.altText} IS NULL OR char_length(${t.altText}) <= 300`),
    check('product_image_position_check', sql`${t.position} BETWEEN 0 AND 1000`),
    check(
      'product_image_size_check',
      sql`${t.width} BETWEEN 1 AND 20000 AND ${t.height} BETWEEN 1 AND 20000`,
    ),
    check('product_image_format_check', sql`${t.sourceFormat} IN ('jpeg', 'png', 'webp', 'avif')`),
  ],
);

/**
 * A number per store that changes whenever its catalog does, so the api can cache published
 * reads. Triggers (migration 0028) bump it at commit, once per transaction; nothing else
 * writes it. No reference to the organization: the row is derived and may outlive the last
 * catalog row.
 */
export const catalogRevision = app
  .table(
    'catalog_revision',
    {
      tenantId: uuid('tenant_id').primaryKey(),
      revision: bigint('revision', { mode: 'number' }).notNull(),
      /** The transaction that made the last bump. */
      xact: bigint('xact', { mode: 'number' }).notNull(),
    },
    () => [tenantIsolationPolicy()],
  )
  .enableRLS();
