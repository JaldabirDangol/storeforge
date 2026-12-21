import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type {
  StoreSupportStatus,
  StoreTicket,
  StoreTicketList,
  StoreTicketSummary,
  TicketCreateData,
  TicketCreated,
} from '@storeforge/contracts';
import {
  createTenantDb,
  member,
  order,
  supportMessage,
  supportTicket,
  user,
  uuidv7,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, asc, desc, eq, gt, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import { APP_CONFIG, type AppConfig } from '../../platform/config/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { ShopperErasureHooks, type Shopper } from '../customers/index.js';
import { queueSupportMail, supportStore } from '../notifications/index.js';
import { ticketToken, tokenMatches } from './links.js';
import { chatEnabled, staffOnline } from './presence.js';
import * as problems from './problems.js';
import { addMessage, lockTicket, type Ticket } from './threads.js';

/** Open or waiting tickets one address may have. */
const MAX_OPEN = 10;
const LIST_LIMIT = 50;

/** Who is asking: the holder of a ticket link, a signed-in shopper, or neither. */
export interface TicketAccess {
  token?: string | undefined;
  shopper: Shopper | null;
}

/** Their own tickets: on the account, or sent as a guest from its address. */
function theirs({ customerId, email }: Shopper): SQL {
  return or(
    eq(supportTicket.customerId, customerId),
    email
      ? and(isNull(supportTicket.customerId), eq(sql`lower(${supportTicket.email})`, email))
      : undefined,
  )!;
}

const summaryColumns = {
  id: supportTicket.id,
  number: supportTicket.number,
  subject: supportTicket.subject,
  status: supportTicket.status,
  channel: supportTicket.channel,
  orderNumber: order.number,
  createdAt: supportTicket.createdAt,
  lastMessageAt: supportTicket.lastMessageAt,
};

type SummaryRow = Omit<StoreTicketSummary, 'createdAt' | 'lastMessageAt'> & {
  createdAt: Date;
  lastMessageAt: Date;
};

const toSummary = (row: SummaryRow): StoreTicketSummary => ({
  ...row,
  createdAt: row.createdAt.toISOString(),
  lastMessageAt: row.lastMessageAt.toISOString(),
});

/** Tickets and live chat as the shopper sees them. Internal notes never leave this service. */
@Injectable()
export class ShopperTicketsService implements OnModuleInit {
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly erasures: ShopperErasureHooks,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  onModuleInit(): void {
    // Messages go with their ticket, and product questions with the account (both cascade).
    this.erasures.register({
      check: () => Promise.resolve(),
      erase: async (tx, shopper) => {
        await tx.delete(supportTicket).where(theirs(shopper));
      },
    });
  }

  status(tenantId: string): Promise<StoreSupportStatus> {
    return this.tenantDb.run({ tenantId }, async (tx) => {
      if (!(await chatEnabled(tx))) return { chat: 'off' as const };
      return { chat: (await staffOnline(tx, tenantId)) ? 'online' : 'offline' };
    });
  }

  create(
    tenantId: string,
    input: TicketCreateData,
    shopper: Shopper | null,
    storeOrigin: string,
  ): Promise<TicketCreated> {
    // The account's own address where there is one, so no other can be written to in its name.
    const email = shopper?.email ?? input.email?.toLowerCase() ?? null;
    if (!email && !shopper) throw problems.emailRequired();
    return this.tenantDb.run({ tenantId }, async (tx) => {
      if (input.channel === 'chat') {
        if (!(await chatEnabled(tx)) || !(await staffOnline(tx, tenantId))) {
          throw problems.chatOffline();
        }
      }
      // One at a time per store: numbers count up, and the open limit holds.
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`support:${tenantId}`}, 0))`,
      );
      const open = await tx
        .select({ id: supportTicket.id })
        .from(supportTicket)
        .where(
          and(
            email
              ? eq(supportTicket.email, email)
              : eq(supportTicket.customerId, shopper!.customerId),
            inArray(supportTicket.status, ['open', 'pending']),
          ),
        )
        .limit(MAX_OPEN);
      if (open.length >= MAX_OPEN) throw problems.tooManyOpen();
      const [last] = await tx
        .select({ number: sql<number>`coalesce(max(${supportTicket.number}), 0)`.mapWith(Number) })
        .from(supportTicket);
      const orderId = input.orderNumber
        ? await this.ownOrder(tx, input.orderNumber, shopper, email)
        : undefined;
      const [ticket] = await tx
        .insert(supportTicket)
        .values({
          tenantId,
          id: uuidv7(),
          number: last!.number + 1,
          channel: input.channel,
          subject: input.subject ?? (input.channel === 'chat' ? 'Live chat' : 'Question'),
          name: input.name,
          email,
          customerId: shopper?.customerId ?? null,
          orderId: orderId ?? null,
          linkSalt: randomBytes(16).toString('hex'),
          lastMessageAt: new Date(),
          shopperSeenAt: input.channel === 'chat' ? new Date() : null,
        })
        .returning();
      await addMessage(tx, ticket!, { author: 'shopper', body: input.message });
      if (input.orderNumber && !orderId) {
        await addMessage(
          tx,
          { ...ticket!, lastSeq: 1 },
          {
            author: 'system',
            internal: true,
            body: `The shopper gave order #${input.orderNumber}, which is not one of theirs.`,
          },
        );
      }
      const token = ticketToken(this.config.authSecret, ticket!);
      const store = await supportStore(tx);
      const base = { storeName: store.name, number: ticket!.number };
      // A chat is read on screen; it is mailed only when a reply finds the shopper gone.
      if (email && input.channel === 'form') {
        await queueSupportMail(tx, tenantId, 'support-shopper', {
          to: email,
          url: `${storeOrigin}/support/tickets/${ticket!.id}#${token}`,
          support: { ...base, step: 'received' },
        });
      }
      if (store.email) {
        await queueSupportMail(tx, tenantId, 'support-staff', {
          to: store.email,
          support: { ...base, step: 'new', subject: ticket!.subject, message: input.message },
        });
      }
      // A guest's address is unproven: the link of a form ticket goes there and nowhere else.
      // A live chat is read on screen, so it has to be handed over; staff see it as unverified.
      const show = shopper !== null || input.channel === 'chat';
      return { id: ticket!.id, number: ticket!.number, ...(show ? { token } : {}) };
    });
  }

  /** The thread with the messages after `after`. Reading it counts as being there. */
  read(tenantId: string, id: string, access: TicketAccess, after: number): Promise<StoreTicket> {
    return this.tenantDb.run({ tenantId }, async (tx) => {
      const own = await this.allowed(tx, id, access);
      await tx
        .update(supportTicket)
        .set({ shopperSeenAt: new Date() })
        .where(eq(supportTicket.id, id));
      return this.thread(tx, id, after, own);
    });
  }

  reply(tenantId: string, id: string, access: TicketAccess, body: string): Promise<StoreTicket> {
    return this.tenantDb.run({ tenantId }, async (tx) => {
      const own = await this.allowed(tx, id, access);
      const ticket = await lockTicket(tx, id);
      if (ticket.status === 'closed') throw problems.ticketClosed();
      await addMessage(
        tx,
        ticket,
        { author: 'shopper', body },
        { status: 'open', shopperSeenAt: new Date() },
      );
      // One mail per turn: more messages before staff answer send nothing further.
      if (ticket.status !== 'open') await this.tellStaff(tx, ticket, body);
      return this.thread(tx, id, ticket.lastSeq, own);
    });
  }

  mine(shopper: Shopper): Promise<StoreTicketList> {
    return this.tenantDb.run({ tenantId: shopper.tenantId }, async (tx) => {
      const rows = await tx
        .select(summaryColumns)
        .from(supportTicket)
        .leftJoin(order, eq(order.id, supportTicket.orderId))
        .where(theirs(shopper))
        .orderBy(desc(supportTicket.lastMessageAt), desc(supportTicket.id))
        .limit(LIST_LIMIT);
      return { items: rows.map(toSummary) };
    });
  }

  /**
   * Whether a signed-in shopper is reading their own ticket, rather than the holder of its link.
   * A wrong link and somebody else's ticket look like a ticket that does not exist.
   */
  private async allowed(tx: TenantTx, id: string, { token, shopper }: TicketAccess) {
    const [ticket] = await tx.select().from(supportTicket).where(eq(supportTicket.id, id));
    if (!ticket) throw problems.notFound();
    if (shopper) {
      const own = await tx
        .select({ id: supportTicket.id })
        .from(supportTicket)
        .where(and(eq(supportTicket.id, id), theirs(shopper)));
      if (own.length > 0) return true;
    }
    if (token && tokenMatches(this.config.authSecret, ticket, token)) return false;
    throw problems.notFound();
  }

  private async thread(
    tx: TenantTx,
    id: string,
    after: number,
    own: boolean,
  ): Promise<StoreTicket> {
    const [row] = await tx
      .select(summaryColumns)
      .from(supportTicket)
      .leftJoin(order, eq(order.id, supportTicket.orderId))
      .where(eq(supportTicket.id, id));
    const messages = await tx
      .select({
        seq: supportMessage.seq,
        author: supportMessage.author,
        body: supportMessage.body,
        createdAt: supportMessage.createdAt,
      })
      .from(supportMessage)
      .where(
        and(
          eq(supportMessage.ticketId, id),
          eq(supportMessage.internal, false),
          inArray(supportMessage.author, ['shopper', 'staff']),
          gt(supportMessage.seq, after),
        ),
      )
      .orderBy(asc(supportMessage.seq));
    return {
      ...toSummary(row!),
      // An order is linked by the address given: to confirm that to a link holder would tell a
      // stranger whose orders that address placed.
      ...(own ? {} : { orderNumber: null }),
      messages: messages.map((m) => ({
        ...m,
        author: m.author as 'shopper' | 'staff',
        createdAt: m.createdAt.toISOString(),
      })),
    };
  }

  private async ownOrder(
    tx: TenantTx,
    number: number,
    shopper: Shopper | null,
    email: string | null,
  ): Promise<string | undefined> {
    const byEmail = email ? eq(sql`lower(${order.email})`, email) : undefined;
    const [found] = await tx
      .select({ id: order.id })
      .from(order)
      .where(
        and(
          eq(order.number, number),
          shopper
            ? or(
                eq(order.customerId, shopper.customerId),
                shopper.email ? and(isNull(order.customerId), byEmail) : undefined,
              )
            : byEmail,
        ),
      );
    return found?.id;
  }

  /** The assignee, else the store's contact address. */
  private async tellStaff(tx: TenantTx, ticket: Ticket, message: string): Promise<void> {
    const store = await supportStore(tx);
    let to = store.email;
    if (ticket.assigneeUserId) {
      const [assignee] = await tx
        .select({ email: user.email })
        .from(member)
        .innerJoin(user, eq(user.id, member.userId))
        .where(
          and(eq(member.organizationId, ticket.tenantId), eq(member.userId, ticket.assigneeUserId)),
        );
      to = assignee?.email ?? to;
    }
    if (!to) return;
    await queueSupportMail(tx, ticket.tenantId, 'support-staff', {
      to,
      support: {
        storeName: store.name,
        number: ticket.number,
        step: 'shopper_reply',
        subject: ticket.subject,
        message,
      },
    });
  }
}
