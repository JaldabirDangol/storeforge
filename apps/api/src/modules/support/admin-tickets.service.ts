import { Inject, Injectable } from '@nestjs/common';
import type {
  AdminMessageData,
  AdminTicket,
  AdminTicketListQuery,
  AdminTicketSummary,
  AdminTicketUpdate,
  Page,
  SupportAssigneeList,
  SupportSettings,
} from '@storeforge/contracts';
import {
  auditLog,
  createTenantDb,
  customer,
  member,
  order,
  supportMessage,
  supportPresence,
  supportSetting,
  supportTicket,
  tenantDomain,
  user,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, asc, desc, eq, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import type pg from 'pg';
import { z } from 'zod';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { APP_CONFIG, httpsOrigin, type AppConfig } from '../../platform/config/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { buildPage, cursorCodec } from '../../platform/http/index.js';
import { ERASED_EMAIL, queueSupportMail, supportStore } from '../notifications/index.js';
import { ticketToken } from './links.js';
import { chatEnabled } from './presence.js';
import * as problems from './problems.js';
import { addMessage, lockTicket, type Ticket } from './threads.js';

/** A chat shopper who polled this recently sees the reply on screen and is not mailed. */
const SHOPPER_HERE_MS = 30_000;

const cursors = cursorCodec('admin.support.tickets', z.tuple([z.iso.datetime(), z.uuid()]));

const summaryColumns = {
  id: supportTicket.id,
  number: supportTicket.number,
  subject: supportTicket.subject,
  status: supportTicket.status,
  priority: supportTicket.priority,
  channel: supportTicket.channel,
  name: supportTicket.name,
  email: supportTicket.email,
  // Written by a signed-in shopper, under their account's own address.
  senderVerified: sql<boolean>`${supportTicket.emailVerifiedAt} is not null or (${supportTicket.customerId} is not null and (${supportTicket.email} is null
    or coalesce(lower(${supportTicket.email}) = lower(${customer.email}), false)))`,
  orderId: supportTicket.orderId,
  orderNumber: order.number,
  assigneeUserId: supportTicket.assigneeUserId,
  assigneeName: user.name,
  createdAt: supportTicket.createdAt,
  lastMessageAt: supportTicket.lastMessageAt,
};

type SummaryRow = Omit<AdminTicketSummary, 'createdAt' | 'lastMessageAt'> & {
  createdAt: Date;
  lastMessageAt: Date;
};

const toSummary = (row: SummaryRow): AdminTicketSummary => ({
  ...row,
  createdAt: row.createdAt.toISOString(),
  lastMessageAt: row.lastMessageAt.toISOString(),
});

/** The staff side of tickets and chat. */
@Injectable()
export class AdminTicketsService {
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  list(ctx: TenantContextOf, query: AdminTicketListQuery): Promise<Page<AdminTicketSummary>> {
    const after = cursors.decode(query.cursor);
    return this.tenantDb.run(ctx, async (tx) => {
      const rows = await this.summaries(
        tx,
        and(
          after
            ? sql`(${supportTicket.lastMessageAt}, ${supportTicket.id}) < (${after[0]}::timestamptz, ${after[1]}::uuid)`
            : undefined,
          query.status && eq(supportTicket.status, query.status),
          query.priority && eq(supportTicket.priority, query.priority),
          query.channel && eq(supportTicket.channel, query.channel),
          query.assignee === 'me' ? eq(supportTicket.assigneeUserId, ctx.userId) : undefined,
          query.assignee === 'none' ? isNull(supportTicket.assigneeUserId) : undefined,
        ),
      ).limit(query.limit + 1);
      const built = buildPage(
        rows,
        query.limit,
        (r) => [r.lastMessageAt.toISOString(), r.id],
        cursors,
      );
      return { data: built.data.map(toSummary), page: built.page };
    });
  }

  get(ctx: TenantContextOf, id: string): Promise<AdminTicket> {
    return this.tenantDb.run(ctx, (tx) => this.detail(tx, id));
  }

  /** A reply to the shopper, or a note only staff see. */
  write(
    ctx: TenantContextOf,
    id: string,
    { body, internal }: AdminMessageData,
  ): Promise<AdminTicket> {
    return this.tenantDb.run(ctx, async (tx) => {
      const ticket = await lockTicket(tx, id);
      await addMessage(
        tx,
        ticket,
        { author: 'staff', staffUserId: ctx.userId, body, internal },
        internal ? {} : { status: 'pending' },
      );
      const here =
        ticket.channel === 'chat' &&
        ticket.shopperSeenAt !== null &&
        Date.now() - ticket.shopperSeenAt.getTime() < SHOPPER_HERE_MS;
      if (!internal && !here) await this.tellShopper(tx, ticket, 'replied', body);
      return this.detail(tx, id);
    });
  }

  update(ctx: TenantContextOf, id: string, input: AdminTicketUpdate): Promise<AdminTicket> {
    return this.tenantDb.run(ctx, async (tx) => {
      const ticket = await lockTicket(tx, id);
      const changes: Partial<Ticket> = {};
      if (input.status !== undefined) changes.status = input.status;
      if (input.priority !== undefined) changes.priority = input.priority;
      if (input.assigneeUserId !== undefined) changes.assigneeUserId = input.assigneeUserId;
      if (input.orderNumber !== undefined) {
        if (input.orderNumber === null) changes.orderId = null;
        else {
          const [found] = await tx
            .select({ id: order.id })
            .from(order)
            .where(eq(order.number, input.orderNumber));
          if (!found) throw problems.orderUnknown();
          changes.orderId = found.id;
        }
      }
      let assignee: { email: string } | undefined;
      if (input.assigneeUserId) {
        [assignee] = await tx
          .select({ email: user.email })
          .from(member)
          .innerJoin(user, eq(user.id, member.userId))
          .where(
            and(eq(member.organizationId, ctx.tenantId), eq(member.userId, input.assigneeUserId)),
          );
        if (!assignee) throw problems.notAMember();
      }
      if (Object.keys(changes).length > 0) {
        await tx
          .update(supportTicket)
          .set({ ...changes, updatedAt: new Date() })
          .where(eq(supportTicket.id, id));
        await tx.insert(auditLog).values({
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          action: 'support.ticket',
          entityType: 'support_ticket',
          entityId: id,
          data: changes,
        });
      }
      if (input.status === 'resolved' && ticket.status !== 'resolved') {
        await this.tellShopper(tx, ticket, 'resolved');
      }
      if (
        assignee &&
        input.assigneeUserId !== ctx.userId &&
        input.assigneeUserId !== ticket.assigneeUserId
      ) {
        const store = await supportStore(tx);
        await queueSupportMail(tx, ctx.tenantId, 'support-staff', {
          to: assignee.email,
          support: {
            storeName: store.name,
            number: ticket.number,
            step: 'assigned',
            subject: ticket.subject,
          },
        });
      }
      return this.detail(tx, id);
    });
  }

  assignees(ctx: TenantContextOf): Promise<SupportAssigneeList> {
    return this.tenantDb.run(ctx, async (tx) => ({
      items: await tx
        .select({ userId: user.id, name: user.name })
        .from(member)
        .innerJoin(user, eq(user.id, member.userId))
        .where(eq(member.organizationId, ctx.tenantId))
        .orderBy(asc(user.name), asc(user.id)),
    }));
  }

  settings(ctx: TenantContextOf): Promise<SupportSettings> {
    return this.tenantDb.run(ctx, async (tx) => ({ chatEnabled: await chatEnabled(tx) }));
  }

  saveSettings(ctx: TenantContextOf, input: SupportSettings): Promise<SupportSettings> {
    return this.tenantDb.run(ctx, async (tx) => {
      await tx
        .insert(supportSetting)
        .values({ tenantId: ctx.tenantId, ...input })
        .onConflictDoUpdate({
          target: supportSetting.tenantId,
          set: { ...input, updatedAt: new Date() },
        });
      await tx.insert(auditLog).values({
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'settings.support',
        entityType: 'tenant_settings',
        entityId: ctx.tenantId,
        data: input,
      });
      return input;
    });
  }

  /** The heartbeat of somebody taking chats. */
  async online(ctx: TenantContextOf): Promise<void> {
    await this.tenantDb.run(ctx, (tx) =>
      tx
        .insert(supportPresence)
        .values({ tenantId: ctx.tenantId, userId: ctx.userId, seenAt: new Date() })
        .onConflictDoUpdate({
          target: [supportPresence.tenantId, supportPresence.userId],
          set: { seenAt: new Date() },
        }),
    );
  }

  async offline(ctx: TenantContextOf): Promise<void> {
    await this.tenantDb.run(ctx, (tx) =>
      tx.delete(supportPresence).where(eq(supportPresence.userId, ctx.userId)),
    );
  }

  private summaries(tx: TenantTx, where: SQL | undefined) {
    return tx
      .select(summaryColumns)
      .from(supportTicket)
      .leftJoin(order, eq(order.id, supportTicket.orderId))
      .leftJoin(user, eq(user.id, supportTicket.assigneeUserId))
      .leftJoin(customer, eq(customer.id, supportTicket.customerId))
      .where(where)
      .orderBy(desc(supportTicket.lastMessageAt), desc(supportTicket.id))
      .$dynamic();
  }

  private async detail(tx: TenantTx, id: string): Promise<AdminTicket> {
    const [row] = await this.summaries(tx, eq(supportTicket.id, id));
    if (!row) throw problems.notFound();
    const messages = await tx
      .select({
        seq: supportMessage.seq,
        author: supportMessage.author,
        staffName: user.name,
        body: supportMessage.body,
        internal: supportMessage.internal,
        createdAt: supportMessage.createdAt,
      })
      .from(supportMessage)
      .leftJoin(user, eq(user.id, supportMessage.staffUserId))
      .where(eq(supportMessage.ticketId, id))
      .orderBy(asc(supportMessage.seq));
    return {
      ...toSummary(row),
      messages: messages.map((m) => ({ ...m, createdAt: m.createdAt.toISOString() })),
    };
  }

  private async tellShopper(
    tx: TenantTx,
    ticket: Ticket,
    step: 'replied' | 'resolved',
    message?: string,
  ): Promise<void> {
    if (!ticket.email || ticket.email === ERASED_EMAIL) return;
    // An unproven chat address is not told what staff wrote: it may belong to somebody else.
    if (ticket.channel === 'chat' && ticket.emailVerifiedAt === null && step === 'replied') return;
    const [domain] = await tx
      .select({ host: tenantDomain.host })
      .from(tenantDomain)
      .where(and(eq(tenantDomain.tenantId, ticket.tenantId), isNotNull(tenantDomain.verifiedAt)))
      .orderBy(asc(tenantDomain.createdAt), asc(tenantDomain.host))
      .limit(1);
    const host = this.config.deploymentMode === 'single' ? this.config.storeHost : domain?.host;
    if (!host) return;
    const token = ticketToken(this.config.authSecret, ticket);
    const store = await supportStore(tx);
    await queueSupportMail(tx, ticket.tenantId, 'support-shopper', {
      to: ticket.email,
      url: `${httpsOrigin(host.split(':')[0]!, this.config.publicHttpsPort)}/support/tickets/${ticket.id}#${token}`,
      support: {
        storeName: store.name,
        number: ticket.number,
        step,
        ...(message ? { message } : {}),
      },
    });
  }
}
