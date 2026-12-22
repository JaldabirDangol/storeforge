import { z } from 'zod';
import { Slug } from './catalog.js';
import { PageQuery, pageOf } from './pagination.js';

/**
 * Customer support: tickets and their threads, live chat by polling, product questions and the
 * FAQ. All text is plain text and is only ever shown as text.
 */

export const TicketStatus = z.enum(['open', 'pending', 'resolved', 'closed']);
export type TicketStatus = z.infer<typeof TicketStatus>;
export const TicketPriority = z.enum(['low', 'normal', 'high', 'urgent']);
export type TicketPriority = z.infer<typeof TicketPriority>;
export const TicketChannel = z.enum(['form', 'chat']);
export type TicketChannel = z.infer<typeof TicketChannel>;

/** The header a guest's ticket link token travels in. */
export const TICKET_TOKEN_HEADER = 'x-ticket-token';
export const SUPPORT_MESSAGE_MAX = 4000;
/** A shopper's message with more links than this is refused as spam. */
export const SUPPORT_MAX_LINKS = 4;

const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\p{Cc}]*$/u, 'No control characters');
const block = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^(?:[^\p{Cc}]|[\n\r\t])*$/u, 'No control characters');
const fewLinks = (value: string) =>
  (value.match(/https?:\/\/|www\./gi)?.length ?? 0) <= SUPPORT_MAX_LINKS;
const shopperText = (max: number) => block(max).refine(fewLinks, 'Too many links');

export const TicketCreate = z
  .object({
    /** `chat` starts a live chat; only while staff are online. */
    channel: TicketChannel.default('form'),
    name: line(100),
    /** Required without a shopper session. Replies go here. */
    email: z.email().max(254).optional(),
    subject: line(150).refine(fewLinks, 'Too many links').optional(),
    message: shopperText(SUPPORT_MESSAGE_MAX),
    /** Linked only when the order is the sender's own. */
    orderNumber: z.number().int().min(1).max(2_147_483_647).optional(),
    /** Left empty by people; a filled one is dropped as spam. */
    website: z.string().max(200).optional(),
  })
  .meta({ id: 'TicketCreate' });
export type TicketCreate = z.input<typeof TicketCreate>;
export type TicketCreateData = z.output<typeof TicketCreate>;

export const TicketCreated = z
  .object({
    id: z.uuid(),
    number: z.number().int(),
    /**
     * For the ticket link: whoever has it can read and reply. Absent for a guest's form message,
     * whose link is only mailed to the address given.
     */
    token: z.string().optional(),
    /**
     * False for a guest's live chat: a code was mailed to the address, and no staff reply is shown
     * until it is sent to `POST /store/support/tickets/{id}/verify`.
     */
    verified: z.boolean(),
  })
  .meta({ id: 'TicketCreated' });
export type TicketCreated = z.infer<typeof TicketCreated>;

export const ShopperMessageWrite = z
  .object({ body: shopperText(SUPPORT_MESSAGE_MAX) })
  .meta({ id: 'ShopperMessageWrite' });
export type ShopperMessageWrite = z.infer<typeof ShopperMessageWrite>;

export const TicketVerify = z
  .object({
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'Six digits'),
  })
  .meta({ id: 'TicketVerify' });
export type TicketVerify = z.infer<typeof TicketVerify>;

export const StoreSupportMessage = z
  .object({
    seq: z.number().int(),
    author: z.enum(['shopper', 'staff']),
    body: z.string(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'StoreSupportMessage' });
export type StoreSupportMessage = z.infer<typeof StoreSupportMessage>;

export const StoreTicketSummary = z
  .object({
    id: z.uuid(),
    number: z.number().int(),
    subject: z.string(),
    status: TicketStatus,
    channel: TicketChannel,
    orderNumber: z.number().int().nullable(),
    createdAt: z.iso.datetime(),
    lastMessageAt: z.iso.datetime(),
  })
  .meta({ id: 'StoreTicketSummary' });
export type StoreTicketSummary = z.infer<typeof StoreTicketSummary>;

export const StoreTicket = StoreTicketSummary.extend({
  /** Internal notes are never among them. */
  messages: z.array(StoreSupportMessage),
  /** False for a guest chat whose address is not yet proven: staff replies are held back. */
  verified: z.boolean(),
}).meta({ id: 'StoreTicket' });
export type StoreTicket = z.infer<typeof StoreTicket>;

export const StoreTicketList = z
  .object({ items: z.array(StoreTicketSummary) })
  .meta({ id: 'StoreTicketList' });
export type StoreTicketList = z.infer<typeof StoreTicketList>;

/** Poll with the highest `seq` already held. */
export const TicketPollQuery = z.object({
  after: z.coerce.number().int().min(0).max(2_147_483_647).default(0),
});
export type TicketPollQuery = z.infer<typeof TicketPollQuery>;

export const StoreSupportStatus = z
  .object({
    /** `offline`: chat is switched on but nobody is there; write a message instead. */
    chat: z.enum(['off', 'offline', 'online']),
  })
  .meta({ id: 'StoreSupportStatus' });
export type StoreSupportStatus = z.infer<typeof StoreSupportStatus>;

export const AdminTicketListQuery = PageQuery.extend({
  status: TicketStatus.optional(),
  priority: TicketPriority.optional(),
  channel: TicketChannel.optional(),
  assignee: z.enum(['me', 'none']).optional(),
});
export type AdminTicketListQuery = z.infer<typeof AdminTicketListQuery>;

export const AdminTicketSummary = StoreTicketSummary.extend({
  priority: TicketPriority,
  name: z.string(),
  email: z.string().nullable(),
  /** False for a guest, or an address that is not the account's: anybody may have typed it. */
  senderVerified: z.boolean(),
  orderId: z.uuid().nullable(),
  assigneeUserId: z.uuid().nullable(),
  assigneeName: z.string().nullable(),
}).meta({ id: 'AdminTicketSummary' });
export type AdminTicketSummary = z.infer<typeof AdminTicketSummary>;

export const AdminSupportMessage = z
  .object({
    seq: z.number().int(),
    author: z.enum(['shopper', 'staff', 'system']),
    staffName: z.string().nullable(),
    body: z.string(),
    internal: z.boolean(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'AdminSupportMessage' });
export type AdminSupportMessage = z.infer<typeof AdminSupportMessage>;

export const AdminTicket = AdminTicketSummary.extend({
  messages: z.array(AdminSupportMessage),
}).meta({ id: 'AdminTicket' });
export type AdminTicket = z.infer<typeof AdminTicket>;

export const AdminTicketPage = pageOf(AdminTicketSummary).meta({ id: 'AdminTicketPage' });

export const AdminMessageWrite = z
  .object({ body: block(SUPPORT_MESSAGE_MAX), internal: z.boolean().default(false) })
  .meta({ id: 'AdminMessageWrite' });
export type AdminMessageWrite = z.input<typeof AdminMessageWrite>;
export type AdminMessageData = z.output<typeof AdminMessageWrite>;

export const AdminTicketUpdate = z
  .object({
    status: TicketStatus.optional(),
    priority: TicketPriority.optional(),
    /** Null takes it off whoever has it. */
    assigneeUserId: z.uuid().nullable().optional(),
    /** Links an order of this store; null unlinks. */
    orderNumber: z.number().int().min(1).max(2_147_483_647).nullable().optional(),
  })
  .meta({ id: 'AdminTicketUpdate' });
export type AdminTicketUpdate = z.infer<typeof AdminTicketUpdate>;

export const SupportAssigneeList = z
  .object({ items: z.array(z.object({ userId: z.uuid(), name: z.string() })) })
  .meta({ id: 'SupportAssigneeList' });
export type SupportAssigneeList = z.infer<typeof SupportAssigneeList>;

export const SupportSettings = z
  .object({ chatEnabled: z.boolean() })
  .meta({ id: 'SupportSettings' });
export type SupportSettings = z.infer<typeof SupportSettings>;

export const QuestionStatus = z.enum(['pending', 'published', 'rejected']);
export type QuestionStatus = z.infer<typeof QuestionStatus>;

export const QuestionWrite = z
  .object({ authorName: line(60), body: shopperText(500) })
  .meta({ id: 'QuestionWrite' });
export type QuestionWrite = z.infer<typeof QuestionWrite>;

export const StoreQuestionList = z
  .object({
    items: z.array(
      z.object({
        authorName: z.string(),
        body: z.string(),
        answer: z.string(),
        createdAt: z.iso.datetime(),
      }),
    ),
  })
  .meta({ id: 'StoreQuestionList' });
export type StoreQuestionList = z.infer<typeof StoreQuestionList>;

export const AdminQuestion = z
  .object({
    id: z.uuid(),
    productTitle: z.string(),
    productSlug: Slug,
    authorName: z.string(),
    body: z.string(),
    answer: z.string().nullable(),
    status: QuestionStatus,
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'AdminQuestion' });
export type AdminQuestion = z.infer<typeof AdminQuestion>;

export const AdminQuestionListQuery = PageQuery.extend({ status: QuestionStatus.optional() });
export type AdminQuestionListQuery = z.infer<typeof AdminQuestionListQuery>;
export const AdminQuestionPage = pageOf(AdminQuestion).meta({ id: 'AdminQuestionPage' });

export const QuestionModeration = z
  .object({
    answer: block(2000).optional(),
    /** `published` needs an answer. */
    status: QuestionStatus.optional(),
  })
  .meta({ id: 'QuestionModeration' });
export type QuestionModeration = z.infer<typeof QuestionModeration>;

export const FaqWrite = z
  .object({
    question: line(200),
    answer: block(4000),
    /** Lower comes first. */
    position: z.number().int().min(0).max(10_000),
    published: z.boolean(),
  })
  .meta({ id: 'FaqWrite' });
export type FaqWrite = z.infer<typeof FaqWrite>;

export const FaqEntry = FaqWrite.extend({ id: z.uuid() }).meta({ id: 'FaqEntry' });
export type FaqEntry = z.infer<typeof FaqEntry>;
export const FaqList = z.object({ items: z.array(FaqEntry) }).meta({ id: 'FaqList' });
export type FaqList = z.infer<typeof FaqList>;
/** A store's FAQ holds at most this many entries. */
export const FAQ_MAX = 100;
