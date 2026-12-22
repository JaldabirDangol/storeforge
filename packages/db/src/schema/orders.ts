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
  unique,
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
/** Providers a shopper can pay through online. Fonepay is absent: it has no public documentation. */
export const ONLINE_PAYMENT_METHODS = ['khalti', 'esewa'] as const;
export type OnlinePaymentMethod = (typeof ONLINE_PAYMENT_METHODS)[number];
export const PAYMENT_METHODS = ['cod', 'bank_transfer', ...ONLINE_PAYMENT_METHODS] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
/** `open`: the provider may still take the money. `review`: a person has to look at it. */
export const PAYMENT_ATTEMPT_STATUSES = [
  'open',
  'completed',
  'closed',
  'review',
  'resolved',
] as const;
export type PaymentAttemptStatus = (typeof PAYMENT_ATTEMPT_STATUSES)[number];
export const REFUND_PROVIDER_STATES = ['sending', 'failed', 'unknown'] as const;
export type RefundProviderState = (typeof REFUND_PROVIDER_STATES)[number];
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

export interface OrderDiscountSnapshot {
  /** A promotion kind, `code`, `free_shipping`, or another discount source's key. */
  kind: string;
  id: string | null;
  name: string;
  amount: number;
}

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
    /** Snapshot of every offer and code used; free delivery entries are not in `discount_amount`. */
    appliedDiscounts: jsonb('applied_discounts')
      .$type<OrderDiscountSnapshot[]>()
      .notNull()
      .default([]),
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
     * This line's share of the order's discount, so a return refunds what was paid for it.
     * NULL on orders placed before promotions: the share is then in proportion to the total.
     */
    discountAmount: bigint('discount_amount', { mode: 'number' }),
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
    check(
      'order_line_discount_check',
      sql`${t.discountAmount} IS NULL OR ${t.discountAmount} BETWEEN 0 AND ${t.lineTotal}`,
    ),
  ],
);

/**
 * How an order is paid. Cash and bank transfer are marked `paid` by staff (`payments:confirm`);
 * an online payment only after the api has asked the provider.
 */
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
    check('payment_method_check', sql`${t.method} IN ('cod', 'bank_transfer', 'khalti', 'esewa')`),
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
 * One try at paying an order through a provider. An order can have several (the shopper gave up
 * and tried again); only the provider's answer to the api's own status check completes one.
 */
export const paymentAttempt = tenantTable(
  'payment_attempt',
  {
    id: id(),
    orderId: uuid('order_id').notNull(),
    provider: text('provider').$type<OnlinePaymentMethod>().notNull(),
    /** `test` or `live`: which of the provider's systems it was started on. */
    mode: text('mode').$type<'test' | 'live'>().notNull(),
    status: text('status').$type<PaymentAttemptStatus>().notNull().default('open'),
    /** The provider's name for the attempt: Khalti's `pidx`, eSewa's `transaction_uuid`. */
    providerRef: text('provider_ref'),
    /** The provider's id of the money taken: what a refund names. */
    transactionId: text('transaction_id'),
    /** The provider's last status word, as sent. */
    providerStatus: text('provider_status'),
    amount: amount('amount'),
    currency: char('currency', { length: 3 }).notNull(),
    /** Where the shopper was sent (Khalti); eSewa's signed form is rebuilt instead. */
    redirectUrl: text('redirect_url'),
    /** After this the provider no longer takes the money on this attempt. */
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    checkedAt: timestamp('checked_at', { withTimezone: true, mode: 'date' }),
    /** Why it needs a person, or why it ended. */
    note: text('note'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ name: 'payment_attempt_pkey', columns: [t.tenantId, t.id] }),
    unique('payment_attempt_ref_key').on(t.tenantId, t.provider, t.providerRef),
    index('payment_attempt_order_idx').on(t.tenantId, t.orderId),
    index('payment_attempt_open_idx')
      .on(t.tenantId, t.checkedAt)
      .where(sql`${t.status} = 'open'`),
    foreignKey({
      name: 'payment_attempt_order_fk',
      columns: [t.tenantId, t.orderId],
      foreignColumns: [order.tenantId, order.id],
    }),
    check('payment_attempt_provider_check', sql`${t.provider} IN ('khalti', 'esewa')`),
    check('payment_attempt_mode_check', sql`${t.mode} IN ('test', 'live')`),
    check(
      'payment_attempt_status_check',
      sql`${t.status} IN ('open', 'completed', 'closed', 'review', 'resolved')`,
    ),
    check('payment_attempt_amount_check', sql`${t.amount} BETWEEN 1 AND ${MAX_AMOUNT}`),
  ],
);

/**
 * Money owed back to the shopper: after a paid order was cancelled, for a return (`return_id`), or
 * a part given back by staff. The refunds of one order never add up to more than was paid
 * (`requestRefund` in the api). One is settled by sending it through the provider's API, or by
 * staff who sent the money another way and record it. Only those outcome columns may change.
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
    /** Why the money is owed, in a few words for staff. */
    reason: text('reason'),
    createdAt: createdAt(),
    paidAt: timestamp('paid_at', { withTimezone: true, mode: 'date' }),
    paidReference: text('paid_reference'),
    paidByUserId: uuid('paid_by_user_id'),
    /** NULL until it is sent through the provider. */
    providerState: text('provider_state').$type<RefundProviderState>(),
    providerMessage: text('provider_message'),
    providerSentAt: timestamp('provider_sent_at', { withTimezone: true, mode: 'date' }),
  },
  (t) => [
    primaryKey({ name: 'refund_pkey', columns: [t.tenantId, t.id] }),
    index('refund_order_idx').on(t.tenantId, t.orderId),
    // One refund for each return of the order.
    unique('refund_return_key').on(t.tenantId, t.returnId),
    foreignKey({
      name: 'refund_order_fk',
      columns: [t.tenantId, t.orderId],
      foreignColumns: [order.tenantId, order.id],
    }),
    check('refund_amount_check', sql`${t.amount} BETWEEN 0 AND ${MAX_AMOUNT}`),
    check(
      'refund_provider_state_check',
      sql`${t.providerState} IS NULL OR ${t.providerState} IN ('sending', 'failed', 'unknown')`,
    ),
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
