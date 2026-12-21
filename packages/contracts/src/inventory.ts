import { z } from 'zod';
import { PageQuery, pageOf } from './pagination.js';

/**
 * Inventory contracts (roadmap task 18): stock per variant, adjustments and their history.
 * Quantities are whole units. Request schemas declare every field they accept; the api's
 * validation pipe turns any other key into a 422.
 */

/** Largest stock one variant may hold (the same bound the database enforces). */
export const MAX_STOCK = 1_000_000_000;

/** Reasons staff may give for a change. */
export const MANUAL_MOVEMENT_REASONS = [
  'received',
  'recount',
  'damaged',
  'lost',
  'returned',
  'correction',
  'other',
] as const;
/** Reasons other modules record (orders, task 21 and 23). Staff cannot choose these. */
export const SYSTEM_MOVEMENT_REASONS = [
  'order_placed',
  'order_cancelled',
  'order_returned',
] as const;
export const MOVEMENT_REASONS = [...MANUAL_MOVEMENT_REASONS, ...SYSTEM_MOVEMENT_REASONS] as const;

export const ManualMovementReason = z
  .enum(MANUAL_MOVEMENT_REASONS)
  .meta({ id: 'StockAdjustmentReason', description: 'Why staff changed the stock' });
export type ManualMovementReason = z.infer<typeof ManualMovementReason>;
export const MovementReason = z
  .enum(MOVEMENT_REASONS)
  .meta({ id: 'StockMovementReason', description: 'Why the stock moved' });
export type MovementReason = z.infer<typeof MovementReason>;

const quantity = z.number().int().min(0).max(MAX_STOCK);
const note = z.string().trim().min(1).max(500);

/**
 * Change one variant's stock by `delta` (positive adds, negative removes) or set it to counted
 * `quantity`; send exactly one. The result may never be below zero.
 */
export const StockAdjust = z
  .object({
    delta: z
      .number()
      .int()
      .min(-MAX_STOCK)
      .max(MAX_STOCK)
      .refine((n) => n !== 0, 'Must not be zero')
      .optional(),
    quantity: quantity.optional(),
    reason: ManualMovementReason,
    note: note.optional(),
  })
  .refine((v) => (v.delta === undefined) !== (v.quantity === undefined), {
    message: 'Send exactly one of delta or quantity',
    path: ['delta'],
  })
  .meta({ id: 'StockAdjust' });
export type StockAdjust = z.infer<typeof StockAdjust>;

/** Stock of one variant, with what staff need to recognise it. */
export const StockItem = z
  .object({
    variantId: z.uuid(),
    productId: z.uuid(),
    productTitle: z.string(),
    /** Option values joined as `M / Red`; null for the default variant of a simple product. */
    variantLabel: z.string().nullable(),
    sku: z.string().nullable(),
    available: z.number().int().min(0),
    /** When the stock last changed; null when it never has. */
    updatedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'StockItem' });
export type StockItem = z.infer<typeof StockItem>;

export const StockListQuery = PageQuery.extend({
  /** Matches the product title or the SKU. */
  q: z.string().trim().min(1).max(100).optional(),
  productId: z.uuid().optional(),
});
export type StockListQuery = z.infer<typeof StockListQuery>;
export const StockPage = pageOf(StockItem).meta({ id: 'StockPage' });

export const StockMovement = z
  .object({
    id: z.uuid(),
    variantId: z.uuid(),
    /** Units added (positive) or removed (negative). */
    delta: z.number().int(),
    balanceAfter: z.number().int().min(0),
    reason: MovementReason,
    note: z.string().nullable(),
    /** The staff user; null when another module made the change. */
    actorUserId: z.uuid().nullable(),
    reference: z.object({ type: z.string(), id: z.uuid() }).nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'StockMovement' });
export type StockMovement = z.infer<typeof StockMovement>;

/** History lists are newest first. */
export const StockMovementListQuery = PageQuery;
export type StockMovementListQuery = z.infer<typeof StockMovementListQuery>;
export const StockMovementPage = pageOf(StockMovement).meta({ id: 'StockMovementPage' });

export const StockAdjustResult = z
  .object({ stock: StockItem, movement: StockMovement })
  .meta({ id: 'StockAdjustResult' });
export type StockAdjustResult = z.infer<typeof StockAdjustResult>;

/** Stock at or below `threshold` is low; `emailEnabled` mails the store's contact address once. */
export const StockAlertSettings = z
  .object({
    threshold: z.number().int().min(0).max(100_000),
    emailEnabled: z.boolean(),
  })
  .meta({ id: 'StockAlertSettings' });
export type StockAlertSettings = z.infer<typeof StockAlertSettings>;

export const LowStockQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type LowStockQuery = z.infer<typeof LowStockQuery>;

/** Variants of published products that are low on stock, emptiest first. */
export const LowStockList = z
  .object({
    threshold: z.number().int(),
    /** All of them; `data` holds the first `limit`. */
    total: z.number().int().min(0),
    data: z.array(
      z.object({
        variantId: z.uuid(),
        productId: z.uuid(),
        productTitle: z.string(),
        variantLabel: z.string().nullable(),
        sku: z.string().nullable(),
        available: z.number().int().min(0),
      }),
    ),
  })
  .meta({ id: 'LowStockList' });
export type LowStockList = z.infer<typeof LowStockList>;
