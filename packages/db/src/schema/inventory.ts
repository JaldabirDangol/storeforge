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
  uuid,
} from 'drizzle-orm/pg-core';
import { uuidv7 } from '../uuidv7.js';
import { productVariant } from './catalog.js';
import { tenantTable } from './tenant-table.js';

/**
 * Inventory (roadmap task 18, docs/architecture/database.md "Inventory"). Stock is counted per
 * variant, in one implicit location (the `stock_location` table of the design arrives when a
 * second location does). Both tables follow the catalog's key rules: `tenant_id` leads every key
 * and the foreign key to the variant is composite.
 */

/** Largest stock a variant may hold; keeps sums far from the integer limit. */
export const MAX_STOCK = 1_000_000_000;

/** Why stock moved. The first group is chosen by staff, the second by other modules. */
export const MANUAL_MOVEMENT_REASONS = [
  'received',
  'recount',
  'damaged',
  'lost',
  'returned',
  'correction',
  'other',
] as const;
export const SYSTEM_MOVEMENT_REASONS = [
  'order_placed',
  'order_cancelled',
  'order_returned',
] as const;
export const MOVEMENT_REASONS = [...MANUAL_MOVEMENT_REASONS, ...SYSTEM_MOVEMENT_REASONS] as const;
export type MovementReason = (typeof MOVEMENT_REASONS)[number];

const STOCK_CAP = sql.raw(String(MAX_STOCK));
const REASON_LIST = sql.raw(MOVEMENT_REASONS.map((r) => `'${r}'`).join(', '));

/**
 * Units on hand for one variant. A variant without a row has none. `available` can never go
 * below zero: the CHECK is what stops two concurrent sales from overselling, whatever the code does.
 */
export const inventoryLevel = tenantTable(
  'inventory_level',
  {
    variantId: uuid('variant_id').notNull(),
    available: integer('available').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'inventory_level_pkey', columns: [t.tenantId, t.variantId] }),
    foreignKey({
      name: 'inventory_level_variant_fk',
      columns: [t.tenantId, t.variantId],
      foreignColumns: [productVariant.tenantId, productVariant.id],
    }).onDelete('cascade'),
    // For the low-stock alerts of a later task.
    index('inventory_level_low_idx')
      .on(t.tenantId, t.available)
      .where(sql`${t.available} <= 10`),
    check('inventory_level_available_check', sql`${t.available} BETWEEN 0 AND ${STOCK_CAP}`),
  ],
);

/** When to call stock low, one row per store; no row means the defaults. */
export const stockAlertSetting = tenantTable(
  'stock_alert_setting',
  {
    /** A variant with this many units or fewer is low on stock. */
    threshold: integer('threshold').notNull(),
    /** Whether the store's contact address is mailed about it. */
    emailEnabled: boolean('email_enabled').notNull().default(true),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'stock_alert_setting_pkey', columns: [t.tenantId] }),
    check('stock_alert_setting_threshold_check', sql`${t.threshold} BETWEEN 0 AND 100000`),
  ],
);

/**
 * The variants the store was already mailed about, so the mail is not repeated. A row is removed
 * when the stock rises above the threshold again.
 */
export const stockAlert = tenantTable(
  'stock_alert',
  {
    variantId: uuid('variant_id').notNull(),
    alertedAt: timestamp('alerted_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'stock_alert_pkey', columns: [t.tenantId, t.variantId] }),
    foreignKey({
      name: 'stock_alert_variant_fk',
      columns: [t.tenantId, t.variantId],
      foreignColumns: [productVariant.tenantId, productVariant.id],
    }).onDelete('cascade'),
  ],
);

/**
 * The append-only ledger of every stock change: `delta` units (never zero), `balance_after` the
 * level once it was applied, the staff user who did it (NULL when another module did, with
 * `reference_*` naming the order). The runtime roles get SELECT and INSERT only, so history
 * cannot be edited or deleted; rows go only when their variant is deleted (cascade).
 */
export const inventoryMovement = tenantTable(
  'inventory_movement',
  {
    id: uuid('id')
      .notNull()
      .$defaultFn(() => uuidv7()),
    variantId: uuid('variant_id').notNull(),
    delta: integer('delta').notNull(),
    balanceAfter: integer('balance_after').notNull(),
    reason: text('reason').$type<MovementReason>().notNull(),
    note: text('note'),
    actorUserId: uuid('actor_user_id'),
    /** What caused it when it was not a person: `order` and the order id. */
    referenceType: text('reference_type'),
    referenceId: uuid('reference_id'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'inventory_movement_pkey', columns: [t.tenantId, t.id] }),
    index('inventory_movement_variant_idx').on(t.tenantId, t.variantId, t.createdAt, t.id),
    index('inventory_movement_reference_idx').on(t.tenantId, t.referenceType, t.referenceId),
    foreignKey({
      name: 'inventory_movement_variant_fk',
      columns: [t.tenantId, t.variantId],
      foreignColumns: [productVariant.tenantId, productVariant.id],
    }).onDelete('cascade'),
    check('inventory_movement_delta_check', sql`${t.delta} <> 0`),
    check('inventory_movement_balance_check', sql`${t.balanceAfter} BETWEEN 0 AND ${STOCK_CAP}`),
    check('inventory_movement_reason_check', sql`${t.reason} IN (${REASON_LIST})`),
    check(
      'inventory_movement_note_check',
      sql`${t.note} IS NULL OR char_length(${t.note}) BETWEEN 1 AND 500`,
    ),
    check(
      'inventory_movement_reference_check',
      sql`(${t.referenceType} IS NULL) = (${t.referenceId} IS NULL)`,
    ),
  ],
);
