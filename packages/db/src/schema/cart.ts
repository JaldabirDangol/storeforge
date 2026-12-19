import { sql } from 'drizzle-orm';
import {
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
import { productVariant } from './catalog.js';
import { tenantTable } from './tenant-table.js';

/**
 * Shopping carts (roadmap task 20). A cart holds no prices and no stock: both are read from the
 * catalog and inventory every time the cart is shown, and stock is only taken when an order is
 * placed (task 21).
 */

/** Largest quantity of one line. */
export const MAX_CART_QUANTITY = 999;

const id = () =>
  uuid('id')
    .notNull()
    .$defaultFn(() => uuidv7());
const createdAt = () =>
  timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow();
const updatedAt = () =>
  timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow();

export const cart = tenantTable(
  'cart',
  {
    id: id(),
    /** SHA-256 (hex) of the random token in the shopper's cookie. The token is never stored. */
    tokenHash: text('token_hash').notNull(),
    /**
     * The signed-in shopper who owns the cart. NULL for a guest. Task 22 adds the customer table
     * and the composite foreign key.
     */
    customerId: uuid('customer_id'),
    /** Past this the cart no longer exists for the shopper. Moved forward by every change. */
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ name: 'cart_pkey', columns: [t.tenantId, t.id] }),
    uniqueIndex('cart_token_hash_key').on(t.tenantId, t.tokenHash),
    index('cart_customer_idx')
      .on(t.tenantId, t.customerId)
      .where(sql`${t.customerId} IS NOT NULL`),
    index('cart_expires_idx').on(t.tenantId, t.expiresAt),
    check('cart_token_hash_check', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
  ],
);

/**
 * One variant and how many of it. `variant_id` becomes NULL when the catalog deletes the variant
 * (migration 0013 limits the SET NULL to that column), so the shopper is told the item is gone
 * instead of losing it silently. The title and label are what the shopper saw when adding it,
 * shown only when the variant can no longer be bought.
 */
export const cartItem = tenantTable(
  'cart_item',
  {
    id: id(),
    cartId: uuid('cart_id').notNull(),
    variantId: uuid('variant_id'),
    productTitle: text('product_title').notNull(),
    variantLabel: text('variant_label'),
    quantity: integer('quantity').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ name: 'cart_item_pkey', columns: [t.tenantId, t.id] }),
    uniqueIndex('cart_item_variant_key').on(t.tenantId, t.cartId, t.variantId),
    index('cart_item_variant_idx').on(t.tenantId, t.variantId),
    foreignKey({
      name: 'cart_item_cart_fk',
      columns: [t.tenantId, t.cartId],
      foreignColumns: [cart.tenantId, cart.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'cart_item_variant_fk',
      columns: [t.tenantId, t.variantId],
      foreignColumns: [productVariant.tenantId, productVariant.id],
    }).onDelete('set null'),
    check(
      'cart_item_quantity_check',
      sql`${t.quantity} BETWEEN 1 AND ${sql.raw(String(MAX_CART_QUANTITY))}`,
    ),
  ],
);
