import { z } from 'zod';
import { Price } from './catalog.js';
import { MAX_STOCK, ManualMovementReason } from './inventory.js';
import { PageQuery, pageOf } from './pagination.js';

/** Work on many records at once: CSV product import, bulk prices and stock, bulk order actions. */

export const MAX_IMPORT_ROWS = 2000;
/** Characters of CSV in one import; with JSON escaping it stays under the 1 MB body limit. */
export const MAX_IMPORT_CHARS = 700_000;
export const MAX_BULK_VARIANTS = 500;
export const MAX_BULK_ORDERS = 50;

export const ProductImportRequest = z
  .object({
    /** The CSV text, header row included. The columns are those of the product export. */
    csv: z.string().min(1).max(MAX_IMPORT_CHARS),
    /** True checks everything and writes nothing. */
    dryRun: z.boolean(),
  })
  .meta({ id: 'ProductImportRequest' });
export type ProductImportRequest = z.infer<typeof ProductImportRequest>;

export const ProductImportResult = z
  .object({
    dryRun: z.boolean(),
    /** False for a dry run, and when any row had an error: then nothing was written. */
    applied: z.boolean(),
    rows: z.number().int(),
    productsCreated: z.number().int(),
    productsUpdated: z.number().int(),
    variantsUpdated: z.number().int(),
    /** `row` counts from 1 for the header, so it matches a spreadsheet's row numbers. */
    errors: z.array(
      z.object({ row: z.number().int(), column: z.string().nullable(), message: z.string() }),
    ),
  })
  .meta({ id: 'ProductImportResult' });
export type ProductImportResult = z.infer<typeof ProductImportResult>;

export const BulkVariantQuery = PageQuery.extend({
  /** Matches the product title or the SKU. */
  q: z.string().trim().min(1).max(100).optional(),
});
export type BulkVariantQuery = z.infer<typeof BulkVariantQuery>;

export const BulkVariantRow = z
  .object({
    variantId: z.uuid(),
    productId: z.uuid(),
    productTitle: z.string(),
    variantLabel: z.string().nullable(),
    sku: z.string().nullable(),
    price: Price,
    compareAtPrice: Price.nullable(),
    costPrice: Price.nullable(),
    available: z.number().int().min(0),
  })
  .meta({ id: 'BulkVariantRow' });
export type BulkVariantRow = z.infer<typeof BulkVariantRow>;
export const BulkVariantPage = pageOf(BulkVariantRow).meta({ id: 'BulkVariantPage' });

const unique = <T>(items: readonly T[]) => new Set(items).size === items.length;

/**
 * Either new values per variant (`items`), or one percentage change of the price of many
 * (`variantIds` with `percent`, for example -10 for ten percent off).
 */
export const BulkPriceUpdate = z
  .object({
    items: z
      .array(
        z.object({
          variantId: z.uuid(),
          price: Price.optional(),
          compareAtPrice: Price.nullable().optional(),
          costPrice: Price.nullable().optional(),
        }),
      )
      .min(1)
      .max(MAX_BULK_VARIANTS)
      .refine((v) => unique(v.map((i) => i.variantId)), 'Each variant appears once')
      .optional(),
    variantIds: z
      .array(z.uuid())
      .min(1)
      .max(MAX_BULK_VARIANTS)
      .refine(unique, 'Each variant appears once')
      .optional(),
    /** Up to two decimals. */
    percent: z
      .number()
      .min(-90)
      .max(1000)
      .refine((n) => n !== 0, 'Must not be zero')
      .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-7, 'At most two decimals')
      .optional(),
  })
  .refine(
    (v) =>
      (v.items !== undefined) !== (v.variantIds !== undefined) &&
      (v.variantIds !== undefined) === (v.percent !== undefined),
    { message: 'Send either items, or variantIds with percent', path: ['items'] },
  )
  .meta({ id: 'BulkPriceUpdate' });
export type BulkPriceUpdate = z.infer<typeof BulkPriceUpdate>;

export const BulkPriceResult = z
  .object({
    updated: z.number().int(),
    /** Was-prices removed because the new price reached them (percentage changes only). */
    compareAtCleared: z.number().int(),
  })
  .meta({ id: 'BulkPriceResult' });
export type BulkPriceResult = z.infer<typeof BulkPriceResult>;

export const BulkStockUpdate = z
  .object({
    items: z
      .array(
        z
          .object({
            variantId: z.uuid(),
            delta: z
              .number()
              .int()
              .min(-MAX_STOCK)
              .max(MAX_STOCK)
              .refine((n) => n !== 0, 'Must not be zero')
              .optional(),
            quantity: z.number().int().min(0).max(MAX_STOCK).optional(),
          })
          .refine((v) => (v.delta === undefined) !== (v.quantity === undefined), {
            message: 'Send exactly one of delta or quantity',
            path: ['delta'],
          }),
      )
      .min(1)
      .max(MAX_BULK_VARIANTS)
      .refine((v) => unique(v.map((i) => i.variantId)), 'Each variant appears once'),
    reason: ManualMovementReason,
    note: z.string().trim().min(1).max(500).optional(),
  })
  .meta({ id: 'BulkStockUpdate' });
export type BulkStockUpdate = z.infer<typeof BulkStockUpdate>;

export const BulkStockResult = z
  .object({
    updated: z.number().int(),
    /** Counted quantities that already matched the stock. */
    unchanged: z.number().int(),
  })
  .meta({ id: 'BulkStockResult' });
export type BulkStockResult = z.infer<typeof BulkStockResult>;

const orderIds = z
  .array(z.uuid())
  .min(1)
  .max(MAX_BULK_ORDERS)
  .refine(unique, 'Each order appears once');

export const BulkOrderStatus = z
  .object({
    orderIds,
    action: z.enum(['confirm', 'ship', 'deliver']),
    /** For `ship`; tracking numbers are set per order. */
    courier: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .regex(/^[^\p{Cc}]*$/u, 'No control characters')
      .optional(),
  })
  .meta({ id: 'BulkOrderStatus' });
export type BulkOrderStatus = z.infer<typeof BulkOrderStatus>;

export const BulkOrderCancel = z
  .object({ orderIds, reason: z.string().trim().min(1).max(500).optional() })
  .meta({ id: 'BulkOrderCancel' });
export type BulkOrderCancel = z.infer<typeof BulkOrderCancel>;

/** Each order is changed on its own: one that cannot be does not stop the others. */
export const BulkOrderResult = z
  .object({
    succeeded: z.number().int(),
    failed: z.number().int(),
    results: z.array(
      z.object({
        orderId: z.uuid(),
        ok: z.boolean(),
        /** Why not, for example `INVALID_ORDER_STATE` or `NOT_FOUND`. */
        code: z.string().nullable(),
      }),
    ),
  })
  .meta({ id: 'BulkOrderResult' });
export type BulkOrderResult = z.infer<typeof BulkOrderResult>;
