import { supportMessage, supportTicket, type SupportAuthor, type TenantTx } from '@storeforge/db';
import { eq } from 'drizzle-orm';
import * as problems from './problems.js';

export type Ticket = typeof supportTicket.$inferSelect;

/** Messages one ticket holds at most. */
const MAX_MESSAGES = 500;

/** The ticket, locked for this transaction, so message numbers are handed out one at a time. */
export async function lockTicket(tx: TenantTx, id: string): Promise<Ticket> {
  const [row] = await tx.select().from(supportTicket).where(eq(supportTicket.id, id)).for('update');
  if (!row) throw problems.notFound();
  return row;
}

/**
 * Adds the next message of a ticket locked with {@link lockTicket} (or made in this transaction)
 * and applies `changes` to the ticket. A staff note does not move the ticket up the inbox.
 */
export async function addMessage(
  tx: TenantTx,
  ticket: Ticket,
  message: { author: SupportAuthor; body: string; staffUserId?: string; internal?: boolean },
  changes: Partial<Ticket> = {},
): Promise<void> {
  if (ticket.lastSeq >= MAX_MESSAGES) throw problems.threadFull();
  const now = new Date();
  const seq = ticket.lastSeq + 1;
  await tx
    .insert(supportMessage)
    .values({ tenantId: ticket.tenantId, ticketId: ticket.id, seq, createdAt: now, ...message });
  await tx
    .update(supportTicket)
    .set({
      lastSeq: seq,
      updatedAt: now,
      ...(message.internal || message.author === 'system' ? {} : { lastMessageAt: now }),
      ...changes,
    })
    .where(eq(supportTicket.id, ticket.id));
}
