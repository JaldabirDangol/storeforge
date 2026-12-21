import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { uuidv7 } from '../uuidv7.js';
import { productVariant } from './catalog.js';
import { customer } from './customers.js';
import { tenantTable } from './tenant-table.js';

/**
 * Orders (roadmap task 21). Everything a shopper bought is stored as a snapshot (titles, prices,
 * address, delivery rate, bank text), so later edits never rewrite history. Orders are never
 * deleted; order management (task 23) changes only the statuses.
 */

export const ORDER_STATUSES = ['pending', 'confirmed', 'fulfilled', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const PAYMENT_METHODS = ['cod', 'bank_transfer'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_STATUSES = ['pending', 'paid'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
/** An order with no `fulfillment` row is still to ship. */
export const FULFILLMENT_STATUSES = ['out_for_delivery', 'delivered'] as const;
export type FulfillmentStatus = (typeof FULFILLMENT_STATUSES)[number];
export const ORDER_EVENT_TYPES = [
  'placed',
  'confirmed',
  'shipped',
  'tracking_updated',
  'delivered',
  'cancelled',
  'payment_confirmed',
  'note',
  'refunded',
] as const;
export type OrderEventType = (typeof ORDER_EVENT_TYPES)[number];

const MAX_AMOUNT = sql.raw(String(Number.MAX_SAFE_INTEGER));

const id = () =>
  uuid('id')
    .notNull()
    .$defaultFn(() => uuidv7());
const amount = (name: string) => bigint(name, { mode: 'number' }).notNull();
const createdAt = () =>
  timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow();
const updatedAt = () =>
  timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow();

/** The last order number of each store; taking the next one locks the row until commit. */
export const orderCounter = tenantTable(
  'order_counter',
  { lastNumber: integer('last_number').notNull() },
  (t) => [primaryKey({ name: 'order_counter_pkey', columns: [t.tenantId] })],
);

export const order = tenantTable(
  'order',
  {
    id: id(),
    /** Human-facing number, counted per store. */
    number: integer('number').notNull(),
    status: text('status').$type<OrderStatus>().notNull().default('pending'),
    /** NULL for a guest. */
    customerId: uuid('customer_id'),
    email: text('email').notNull(),
    name: text('name').notNull(),
    phone: text('phone').notNull(),
    province: text('province').notNull(),
    district: text('district').notNull(),
    municipality: text('municipality').notNull(),
    street: text('street').notNull(),
    landmark: text('landmark'),
    deliveryZoneName: text('delivery_zone_name').notNull(),
    deliveryRateName: text('delivery_rate_name').notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    subtotal: amount('subtotal'),
    discountAmount: amount('discount_amount'),
    discountCode: text('discount_code'),
    deliveryAmount: amount('delivery_amount'),
    total: amount('total'),
    /** SHA-256 (hex) of the token that opens the confirmation page. */
    accessTokenHash: text('access_token_hash').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ name: 'order_pkey', columns: [t.tenantId, t.id] }),
    unique('order_number_key').on(t.tenantId, t.number),
    index('order_status_idx').on(t.tenantId, t.status, t.createdAt),
    index('order_customer_idx')
      .on(t.tenantId, t.customerId)
      .where(sql`${t.customerId} IS NOT NULL`),
    foreignKey({
      name: 'order_customer_fk',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customer.tenantId, customer.id],
    }),
    check(
      'order_status_check',
      sql`${t.status} IN ('pending', 'confirmed', 'fulfilled', 'cancelled')`,
    ),
    check('order_number_check', sql`${t.number} >= 1`),
    check('order_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check(
      'order_amounts_check',
      sql`${t.subtotal} BETWEEN 0 AND ${MAX_AMOUNT} AND ${t.discountAmount} BETWEEN 0 AND ${t.subtotal} AND ${t.deliveryAmount} BETWEEN 0 AND ${MAX_AMOUNT} AND ${t.total} BETWEEN 0 AND ${MAX_AMOUNT} AND ${t.total} = ${t.subtotal} - ${t.discountAmount} + ${t.deliveryAmount}`,
    ),
    check('order_access_token_hash_check', sql`${t.accessTokenHash} ~ '^[0-9a-f]{64}$'`),
  ],
);

/** `variant_id` becomes NULL if the variant is deleted (migration 0018 limits the SET NULL). */
export const orderLine = tenantTable(
  'order_line',
  {
    id: id(),
    orderId: uuid('order_id').notNull(),
    variantId: uuid('variant_id'),
    productTitle: text('product_title').notNull(),
    variantLabel: text('variant_label'),
    sku: text('sku'),
    unitPrice: amount('unit_price'),
    quantity: integer('quantity').notNull(),
    lineTotal: amount('line_total'),
    /**
     * The variant's cost price when the order was placed, filled by a database trigger
     * (migration 0035) so every way of placing an order records it; NULL when none was set.
     */
    unitCost: bigint('unit_cost', { mode: 'number' }),
    /** Whether the product could be returned when it was bought (trigger, migration 0042). */
    returnable: boolean('returnable').notNull().default(true),
    position: integer('position').notNull(),
  },
  (t) => [
    primaryKey({ name: 'order_line_pkey', columns: [t.tenantId, t.id] }),
    index('order_line_order_idx').on(t.tenantId, t.orderId),
    index('order_line_variant_idx').on(t.tenantId, t.variantId),
    foreignKey({
      name: 'order_line_order_fk',
      columns: [t.tenantId, t.orderId],
      foreignColumns: [order.tenantId, order.id],
    }),
    foreignKey({
      name: 'order_line_variant_fk',
      columns: [t.tenantId, t.variantId],
      foreignColumns: [productVariant.tenantId, productVariant.id],
    }).onDelete('set null'),
    check(
      'order_line_amounts_check',
      sql`${t.quantity} >= 1 AND ${t.unitPrice} >= 0 AND ${t.lineTotal} = ${t.unitPrice} * ${t.quantity} AND ${t.lineTotal} <= ${MAX_AMOUNT}`,
    ),
  ],
);

/** How an order is paid. Marked `paid` only by staff (`payments:confirm`, task 23). */
export const payment = tenantTable(
  'payment',
  {
    id: id(),
    orderId: uuid('order_id').notNull(),
    method: text('method').$type<PaymentMethod>().notNull(),
    status: text('status').$type<PaymentStatus>().notNull().default('pending'),
    amount: amount('amount'),
    currency: char('currency', { length: 3 }).notNull(),
    /** The bank transfer text the shopper was shown; NULL for cash on delivery. */
    instructions: text('instructions'),
    /** The transfer reference staff checked; NULL until confirmed, optional for COD. */
    reference: text('reference'),
    confirmedByUserId: uuid('confirmed_by_user_id'),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true, mode: 'date' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ name: 'payment_pkey', columns: [t.tenantId, t.id] }),
    unique('payment_order_key').on(t.tenantId, t.orderId),
    foreignKey({
      name: 'payment_order_fk',
      columns: [t.tenantId, t.orderId],
      foreignColumns: [order.tenantId, order.id],
    }),
    check('payment_method_check', sql`${t.method} IN ('cod', 'bank_transfer')`),
    check('payment_status_check', sql`${t.status} IN ('pending', 'paid')`),
    check('payment_amount_check', sql`${t.amount} BETWEEN 0 AND ${MAX_AMOUNT}`),
  ],
);

/** The shipment of an order (one per order). */
export const fulfillment = tenantTable(
  'fulfillment',
  {
    id: id(),
    orderId: uuid('order_id').notNull(),
    status: text('status').$type<FulfillmentStatus>().notNull().default('out_for_delivery'),
    courier: text('courier'),
    trackingNumber: text('tracking_number'),
    shippedAt: timestamp('shipped_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    deliveredAt: timestamp('delivered_at', { withTimezone: true, mode: 'date' }),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ name: 'fulfillment_pkey', columns: [t.tenantId, t.id] }),
    unique('fulfillment_order_key').on(t.tenantId, t.orderId),
    foreignKey({
      name: 'fulfillment_order_fk',
      columns: [t.tenantId, t.orderId],
      foreignColumns: [order.tenantId, order.id],
    }),
    check('fulfillment_status_check', sql`${t.status} IN ('out_for_delivery', 'delivered')`),
  ],
);

/** Status history and staff notes. Append-only: the runtime role gets SELECT and INSERT. */
export const orderEvent = tenantTable(
  'order_event',
  {
    id: id(),
    orderId: uuid('order_id').notNull(),
    type: text('type').$type<OrderEventType>().notNull(),
    /** NULL for what the shopper or the system did. */
    actorUserId: uuid('actor_user_id'),
    note: text('note'),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: 'order_event_pkey', columns: [t.tenantId, t.id] }),
    index('order_event_order_idx').on(t.tenantId, t.orderId, t.createdAt),
    foreignKey({
      name: 'order_event_order_fk',
      columns: [t.tenantId, t.orderId],
      foreignColumns: [order.tenantId, order.id],
    }),
    check(
      'order_event_type_check',
      sql`${t.type} IN ('placed', 'confirmed', 'shipped', 'tracking_updated', 'delivered', 'cancelled', 'payment_confirmed', 'note', 'refunded')`,
    ),
  ],
);

/**
 * Money owed back after a paid order was cancelled, or for a return. The money is sent outside the platform;
 * staff record when it was (`paid_at`), the only columns that may change.
 */
export const refund = tenantTable(
  'refund',
  {
    id: id(),
    orderId: uuid('order_id').notNull(),
    /** The return this pays back (foreign key in migration 0042); NULL for a cancelled order. */
    returnId: uuid('return_id'),
    amount: amount('amount'),
    currency: char('currency', { length: 3 }).notNull(),
    /** NULL when the shopper cancelled their own order. */
    createdByUserId: uuid('created_by_user_id'),
    createdAt: createdAt(),
    paidAt: timestamp('paid_at', { withTimezone: true, mode: 'date' }),
    paidReference: text('paid_reference'),
    paidByUserId: uuid('paid_by_user_id'),
  },
  (t) => [
    primaryKey({ name: 'refund_pkey', columns: [t.tenantId, t.id] }),
    // One for the cancellation of an order, one for each return of it.
    uniqueIndex('refund_order_key')
      .on(t.tenantId, t.orderId)
      .where(sql`${t.returnId} IS NULL`),
    unique('refund_return_key').on(t.tenantId, t.returnId),
    foreignKey({
      name: 'refund_order_fk',
      columns: [t.tenantId, t.orderId],
      foreignColumns: [order.tenantId, order.id],
    }),
    check('refund_amount_check', sql`${t.amount} BETWEEN 0 AND ${MAX_AMOUNT}`),
  ],
);

/**
 * A phone number or email address the store refuses orders from (threat model, fake cash on
 * delivery orders). Values are stored as checkout compares them; see `blockedValue`.
 */
export const blockedContact = tenantTable(
  'blocked_contact',
  {
    id: id(),
    kind: text('kind').$type<'phone' | 'email'>().notNull(),
    value: text('value').notNull(),
    createdByUserId: uuid('created_by_user_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: 'blocked_contact_pkey', columns: [t.tenantId, t.id] }),
    unique('blocked_contact_value_key').on(t.tenantId, t.kind, t.value),
    check('blocked_contact_kind_check', sql`${t.kind} IN ('phone', 'email')`),
    check('blocked_contact_value_check', sql`char_length(${t.value}) BETWEEN 3 AND 254`),
  ],
);
