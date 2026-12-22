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
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { uuidv7 } from '../uuidv7.js';
import { product } from './catalog.js';
import { customer } from './customers.js';
import { order } from './orders.js';
import { tenantTable } from './tenant-table.js';

/**
 * Customer support: tickets and their threads, live chat (a ticket of channel `chat`), product
 * questions and the FAQ. Everything a shopper wrote is deleted with their account.
 */

/** `open` waits for staff, `pending` for the shopper; a `closed` one takes no more replies. */
export const TICKET_STATUSES = ['open', 'pending', 'resolved', 'closed'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const TICKET_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];
export const TICKET_CHANNELS = ['form', 'chat'] as const;
export type TicketChannel = (typeof TICKET_CHANNELS)[number];
export const SUPPORT_AUTHORS = ['shopper', 'staff', 'system'] as const;
export type SupportAuthor = (typeof SUPPORT_AUTHORS)[number];
export const QUESTION_STATUSES = ['pending', 'published', 'rejected'] as const;
export type QuestionStatus = (typeof QUESTION_STATUSES)[number];

const list = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(', '));
const id = () =>
  uuid('id')
    .notNull()
    .$defaultFn(() => uuidv7());
const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const createdAt = () => at('created_at').notNull().defaultNow();

export const supportTicket = tenantTable(
  'support_ticket',
  {
    id: id(),
    /** Counts up per store; what staff and shopper call the ticket. */
    number: integer('number').notNull(),
    channel: text('channel').$type<TicketChannel>().notNull().default('form'),
    status: text('status').$type<TicketStatus>().notNull().default('open'),
    priority: text('priority').$type<TicketPriority>().notNull().default('normal'),
    subject: text('subject').notNull(),
    name: text('name').notNull(),
    /** Null only for a signed-in shopper without an address: nobody is mailed. */
    email: text('email'),
    customerId: uuid('customer_id'),
    orderId: uuid('order_id'),
    /** A member of the store's staff (`app.user`). */
    assigneeUserId: uuid('assignee_user_id'),
    /** Random; the link token is an HMAC of it, so it can be mailed again and is never stored. */
    linkSalt: text('link_salt').notNull(),
    /** The `seq` of the newest message. */
    lastSeq: integer('last_seq').notNull().default(0),
    /** When the shopper last read the thread: while recent, they are not mailed a chat reply. */
    shopperSeenAt: at('shopper_seen_at'),
    /**
     * When the address was proven: by the shopper's own sign-in, or by the emailed code of a guest
     * chat. Until then a guest chat shows no staff reply and is on no account.
     */
    emailVerifiedAt: at('email_verified_at'),
    /** HMAC of the emailed code of a guest chat; cleared once used or after too many tries. */
    verifyCodeHash: text('verify_code_hash'),
    verifyExpiresAt: at('verify_expires_at'),
    verifyAttempts: integer('verify_attempts').notNull().default(0),
    lastMessageAt: at('last_message_at').notNull().defaultNow(),
    createdAt: createdAt(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'support_ticket_pkey', columns: [t.tenantId, t.id] }),
    unique('support_ticket_number_key').on(t.tenantId, t.number),
    index('support_ticket_recent_idx').on(t.tenantId, t.lastMessageAt, t.id),
    index('support_ticket_customer_idx').on(t.tenantId, t.customerId),
    index('support_ticket_email_idx').on(t.tenantId, t.email),
    foreignKey({
      name: 'support_ticket_customer_fk',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customer.tenantId, customer.id],
    }),
    foreignKey({
      name: 'support_ticket_order_fk',
      columns: [t.tenantId, t.orderId],
      foreignColumns: [order.tenantId, order.id],
    }),
    check('support_ticket_channel_check', sql`${t.channel} IN (${list(TICKET_CHANNELS)})`),
    check('support_ticket_status_check', sql`${t.status} IN (${list(TICKET_STATUSES)})`),
    check('support_ticket_priority_check', sql`${t.priority} IN (${list(TICKET_PRIORITIES)})`),
    check(
      'support_ticket_text_check',
      sql`char_length(${t.subject}) BETWEEN 1 AND 150 AND char_length(${t.name}) BETWEEN 1 AND 100 AND char_length(coalesce(${t.email}, '-')) BETWEEN 1 AND 254`,
    ),
  ],
);

export const supportMessage = tenantTable(
  'support_message',
  {
    id: id(),
    ticketId: uuid('ticket_id').notNull(),
    /** 1, 2, 3 within the ticket, taken with the ticket row locked: what polling continues from. */
    seq: integer('seq').notNull(),
    author: text('author').$type<SupportAuthor>().notNull(),
    staffUserId: uuid('staff_user_id'),
    body: text('body').notNull(),
    /** A staff note: the shopper never sees it. */
    internal: boolean('internal').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: 'support_message_pkey', columns: [t.tenantId, t.id] }),
    unique('support_message_seq_key').on(t.tenantId, t.ticketId, t.seq),
    foreignKey({
      name: 'support_message_ticket_fk',
      columns: [t.tenantId, t.ticketId],
      foreignColumns: [supportTicket.tenantId, supportTicket.id],
    }).onDelete('cascade'),
    check('support_message_author_check', sql`${t.author} IN (${list(SUPPORT_AUTHORS)})`),
    check('support_message_internal_check', sql`NOT ${t.internal} OR ${t.author} <> 'shopper'`),
    check('support_message_body_check', sql`char_length(${t.body}) BETWEEN 1 AND 4000`),
  ],
);

/** One row per store, made on the first save. No row means live chat is off. */
export const supportSetting = tenantTable(
  'support_setting',
  {
    chatEnabled: boolean('chat_enabled').notNull().default(false),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: 'support_setting_pkey', columns: [t.tenantId] })],
);

/** Staff who are taking chats: one heartbeat row each, stale after a minute. */
export const supportPresence = tenantTable(
  'support_presence',
  { userId: uuid('user_id').notNull(), seenAt: at('seen_at').notNull().defaultNow() },
  (t) => [primaryKey({ name: 'support_presence_pkey', columns: [t.tenantId, t.userId] })],
);

/** A signed-in shopper's question about a product; shown once staff answer and publish it. */
export const productQuestion = tenantTable(
  'product_question',
  {
    id: id(),
    productId: uuid('product_id').notNull(),
    customerId: uuid('customer_id').notNull(),
    authorName: text('author_name').notNull(),
    body: text('body').notNull(),
    answer: text('answer'),
    status: text('status').$type<QuestionStatus>().notNull().default('pending'),
    answeredByUserId: uuid('answered_by_user_id'),
    answeredAt: at('answered_at'),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: 'product_question_pkey', columns: [t.tenantId, t.id] }),
    index('product_question_product_idx').on(t.tenantId, t.productId, t.createdAt),
    index('product_question_recent_idx').on(t.tenantId, t.createdAt, t.id),
    foreignKey({
      name: 'product_question_product_fk',
      columns: [t.tenantId, t.productId],
      foreignColumns: [product.tenantId, product.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'product_question_customer_fk',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customer.tenantId, customer.id],
    }).onDelete('cascade'),
    check('product_question_status_check', sql`${t.status} IN (${list(QUESTION_STATUSES)})`),
    check(
      'product_question_published_check',
      sql`${t.status} <> 'published' OR ${t.answer} IS NOT NULL`,
    ),
    check(
      'product_question_text_check',
      sql`char_length(${t.authorName}) BETWEEN 1 AND 60 AND char_length(${t.body}) BETWEEN 1 AND 500 AND char_length(coalesce(${t.answer}, '-')) BETWEEN 1 AND 2000`,
    ),
  ],
);

export const faqEntry = tenantTable(
  'faq_entry',
  {
    id: id(),
    question: text('question').notNull(),
    answer: text('answer').notNull(),
    position: integer('position').notNull().default(0),
    published: boolean('published').notNull().default(false),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'faq_entry_pkey', columns: [t.tenantId, t.id] }),
    check(
      'faq_entry_text_check',
      sql`char_length(${t.question}) BETWEEN 1 AND 200 AND char_length(${t.answer}) BETWEEN 1 AND 4000`,
    ),
  ],
);
