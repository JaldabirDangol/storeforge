import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, pgPolicy, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from '../uuidv7.js';
import { app, appUser, appWorker } from './app.js';
import { organization } from './organization.js';
import { tenantIsolationPolicy } from './tenant-table.js';

/** Mail that belongs to no business: staff are global users (verification, password reset). */
export const PLATFORM_OUTBOX_KINDS = ['verify-email', 'reset-password'] as const;
/**
 * Mail to a shopper about their order (roadmap task 26): one kind per order event that the
 * shopper hears about. Staff notes and nothing else produce no mail.
 */
export const ORDER_MAIL_KINDS = [
  'order-placed',
  'order-confirmed',
  'order-shipped',
  'order-tracking-updated',
  'order-delivered',
  'order-cancelled',
  'order-payment-confirmed',
  /** To the store itself, not the shopper: a new order was placed. */
  'order-new',
] as const;
/** Mail to the store about its own stock. */
export const STOCK_MAIL_KINDS = ['low-stock'] as const;
/** Mail about a return: to the shopper at each step, and to the store when one is asked for. */
export const RETURN_MAIL_KINDS = ['return-update', 'return-new'] as const;
/** Support: to the shopper about their ticket, and to staff about one. */
export const SUPPORT_MAIL_KINDS = ['support-shopper', 'support-staff'] as const;
/** Text messages (to a `+977` number); the worker sends these through the SMS provider. */
export const SMS_KINDS = ['sms-code', 'sms-order', 'sms-notice'] as const;
/** Push notifications to the shopper app's devices; the worker sends these through Expo. */
export const PUSH_KINDS = ['push-order'] as const;
/** Mail written for one business, under its tenant. */
export const TENANT_OUTBOX_KINDS = [
  'invitation',
  'shopper-code',
  'shopper-delete-code',
  'shopper-account-notice',
  ...SMS_KINDS,
  ...PUSH_KINDS,
  ...ORDER_MAIL_KINDS,
  ...STOCK_MAIL_KINDS,
  ...RETURN_MAIL_KINDS,
  ...SUPPORT_MAIL_KINDS,
] as const;

export type PlatformOutboxKind = (typeof PLATFORM_OUTBOX_KINDS)[number];
export type TenantOutboxKind = (typeof TENANT_OUTBOX_KINDS)[number];
export type OrderMailKind = (typeof ORDER_MAIL_KINDS)[number];
export type SmsKind = (typeof SMS_KINDS)[number];
export type PushKind = (typeof PUSH_KINDS)[number];
export type OutboxKind = PlatformOutboxKind | TenantOutboxKind;
export type OutboxStatus = 'pending' | 'sending' | 'sent' | 'dead';

/** True for the order mail kinds. */
export function isOrderMailKind(kind: string): kind is OrderMailKind {
  return (ORDER_MAIL_KINDS as readonly string[]).includes(kind);
}

/** True for the kinds that are text messages. */
export function isSmsKind(kind: string): kind is SmsKind {
  return (SMS_KINDS as readonly string[]).includes(kind);
}

/** True for the kinds that are push notifications. */
export function isPushKind(kind: string): kind is PushKind {
  return (PUSH_KINDS as readonly string[]).includes(kind);
}

/**
 * What a push notification says. No personal data: it shows on a locked screen, and Expo and the
 * platform's push service see it.
 */
export interface PushNotice {
  title: string;
  body: string;
  /** Handed to the app when the notification is opened. */
  data: { orderId: string };
}

/** A change to how a shopper signs in, told to the address or number the account already had. */
export type AccountChange = 'phone_added' | 'phone_removed' | 'email_added';

/** What an order status text says. */
export interface OrderSms {
  number: number;
  event: 'confirmed' | 'shipped' | 'delivered' | 'cancelled';
  courier: string | null;
  trackingNumber: string | null;
}

/** One line of an order, as it was bought. Amounts are minor units of the order's currency. */
export interface OrderMailLine {
  title: string;
  variant: string | null;
  quantity: number;
  lineTotal: number;
}

/**
 * The order as it stood when the event happened, copied into the mail row in the same
 * transaction. The worker renders from this alone, so it reads no order table (it has no grant on
 * them) and the mail says what was true at that moment, not what is true when it is sent.
 * No street address or phone number: the mail does not need them.
 */
export interface OrderMail {
  storeName: string;
  /** The store's contact address and phone from its settings, when set. */
  storeEmail: string | null;
  storePhone: string | null;
  number: number;
  /** The shopper's name, as they typed it at checkout. */
  name: string;
  currency: string;
  lines: OrderMailLine[];
  subtotal: number;
  discountCode: string | null;
  discountAmount: number;
  /** Each offer and code used; absent on rows queued before offers existed. */
  offers?: { kind: string; name: string; amount: number }[];
  deliveryRateName: string;
  deliveryAmount: number;
  total: number;
  paymentMethod: 'cod' | 'bank_transfer' | 'khalti' | 'esewa';
  paymentStatus: 'pending' | 'paid';
  /** The bank transfer text the shopper was shown; null for cash on delivery. */
  paymentInstructions: string | null;
  /** `order-cancelled` only: the shopper cancelled it themselves. */
  cancelledByShopper?: boolean;
  courier: string | null;
  trackingNumber: string | null;
}

export type ReturnMailStep =
  'requested' | 'approved' | 'rejected' | 'cancelled' | 'received' | 'completed' | 'refund_sent';

/** A return as it stood at one step, copied into the mail row like {@link OrderMail}. */
export interface ReturnMail {
  storeName: string;
  storeEmail: string | null;
  storePhone: string | null;
  orderNumber: number;
  name: string;
  currency: string;
  step: ReturnMailStep;
  items: { title: string; variant: string | null; quantity: number }[];
  /** What staff wrote for the shopper. */
  note: string | null;
  /** The refund, in minor units; null when there is none. */
  refundAmount: number | null;
}

/** What a support mail says. A shopper mail never repeats what the shopper typed. */
export interface SupportMail {
  storeName: string;
  number: number;
  step: 'received' | 'replied' | 'resolved' | 'new' | 'shopper_reply' | 'assigned' | 'verify';
  /** `replied`: what staff wrote. Staff mail: what the shopper wrote. `verify`: the code. */
  message?: string;
  /** Staff mail only. */
  subject?: string;
}

/** The variants that just became low on stock. */
export interface LowStockMail {
  storeName: string;
  threshold: number;
  /** At most 50; `more` counts the rest. */
  items: { title: string; variant: string | null; sku: string | null; available: number }[];
  more: number;
}

/**
 * What the worker needs to render and send one mail. It holds an address and a one-time link,
 * sign-in code or order details, so it is cleared (NULL) as soon as the row is sent or given up.
 */
export interface OutboxPayload {
  to: string;
  /** The one-time link (staff mail), or the order status link (`order-placed`). */
  url?: string;
  /** The shopper's one-time code (`shopper-code`, `shopper-delete-code`, `sms-code`). */
  code?: string;
  /** `sms-code` (and a `shopper-code` for `link_email`): what the code does, and when it stops working (not worth sending after). */
  purpose?: 'sign_in' | 'delete_account' | 'link_phone' | 'link_email';
  expiresAt?: string;
  /** `shopper-account-notice` and `sms-notice`. */
  change?: AccountChange;
  /** `sms-order`. */
  orderSms?: OrderSms;
  /** `push-order`: the notice. `to` is then the customer id; the worker looks up the devices. */
  push?: PushNotice;
  businessName?: string;
  /** The order (order mail kinds). */
  order?: OrderMail;
  /** The low stock mail. */
  stock?: LowStockMail;
  /** The support mail kinds; `url` is the shopper's ticket link. */
  support?: SupportMail;
  /** The return mail kinds. */
  returned?: ReturnMail;
}

const kindList = (kinds: readonly string[]) => sql.raw(kinds.map((k) => `'${k}'`).join(', '));

/**
 * The transactional outbox (architecture overview, "Transactional outbox"). The api inserts a row
 * in the transaction that causes the mail; the worker claims due rows with
 * `FOR UPDATE SKIP LOCKED`, sends them, and marks them sent, or schedules a retry, or gives up
 * (`dead`) with the error recorded. See `src/outbox.ts`.
 *
 * Two kinds of row share the table, told apart by `tenant_id`:
 * - tenant mail (`tenant_id` set: invitations, shopper codes, order mail) is an ordinary tenant row: the
 *   api writes it only inside `TenantDb.run` for that tenant (`tenant_isolation`);
 * - platform mail (`tenant_id` NULL: email verification and password reset for staff, who are
 *   global users) can be inserted by the api with no tenant (`outbox_platform_insert`), and no
 *   tenant can ever read it.
 *
 * RLS is enabled and forced. The api (`app_user`) may only INSERT: it cannot read or change any
 * outbox row, its own tenant's included. The worker (`app_worker`) sees and updates every row
 * through two policies on this table only (multi-tenancy, "How the worker is restricted"), with
 * UPDATE granted on the delivery columns only, so it cannot move a row to another tenant, change
 * its kind or insert or delete rows. Grants are in migration 0006.
 */
export const outbox = app
  .table(
    'outbox',
    {
      id: uuid('id')
        .primaryKey()
        .$defaultFn(() => uuidv7()),
      /** NULL for platform mail; see the table comment. */
      tenantId: uuid('tenant_id').references(() => organization.id),
      kind: text('kind').$type<OutboxKind>().notNull(),
      payload: jsonb('payload').$type<OutboxPayload>(),
      status: text('status').$type<OutboxStatus>().notNull().default('pending'),
      /** Delivery attempts started so far (a claim counts as one). */
      attempts: integer('attempts').notNull().default(0),
      /** A pending row is due from this time (retries are scheduled with backoff). */
      nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true, mode: 'date' }).notNull(),
      /** While `sending`: the claim's lease. A row whose lease ran out is claimed again. */
      lockedUntil: timestamp('locked_until', { withTimezone: true, mode: 'date' }),
      /** The last failure, redacted (no address, link or token). */
      lastError: text('last_error'),
      createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull(),
      sentAt: timestamp('sent_at', { withTimezone: true, mode: 'date' }),
    },
    (t) => [
      // The worker's claim: due pending rows, and sending rows whose lease ran out.
      index('outbox_pending_due_idx')
        .on(t.nextAttemptAt)
        .where(sql`${t.status} = 'pending'`),
      index('outbox_sending_lease_idx')
        .on(t.lockedUntil)
        .where(sql`${t.status} = 'sending'`),
      check(
        'outbox_kind_check',
        sql`(${t.tenantId} IS NULL AND ${t.kind} IN (${kindList(PLATFORM_OUTBOX_KINDS)}))
          OR (${t.tenantId} IS NOT NULL AND ${t.kind} IN (${kindList(TENANT_OUTBOX_KINDS)}))`,
      ),
      check(
        'outbox_status_check',
        sql`(${t.status} IN ('pending', 'sending') AND ${t.payload} IS NOT NULL)
          OR (${t.status} IN ('sent', 'dead') AND ${t.payload} IS NULL)`,
      ),
      check('outbox_lease_check', sql`(${t.status} = 'sending') = (${t.lockedUntil} IS NOT NULL)`),
      check('outbox_attempts_check', sql`${t.attempts} >= 0`),
      tenantIsolationPolicy(),
      // Platform mail: the api inserts it with or without a tenant set; nobody can read it back.
      pgPolicy('outbox_platform_insert', {
        as: 'permissive',
        for: 'insert',
        to: [appUser],
        withCheck: sql`tenant_id IS NULL`,
      }),
      // The worker's queue view: every row, every tenant (this table only).
      pgPolicy('outbox_worker_select', {
        as: 'permissive',
        for: 'select',
        to: [appWorker],
        using: sql`true`,
      }),
      pgPolicy('outbox_worker_update', {
        as: 'permissive',
        for: 'update',
        to: [appWorker],
        using: sql`true`,
        withCheck: sql`true`,
      }),
    ],
  )
  .enableRLS();
