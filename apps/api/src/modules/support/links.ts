import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Ticket } from './threads.js';

/**
 * The token of a ticket link: an HMAC of the ticket's random salt, so it can be mailed again with
 * each reply while the database holds nothing that opens the ticket on its own.
 */
export function ticketToken(secret: string, ticket: Pick<Ticket, 'tenantId' | 'id' | 'linkSalt'>) {
  return createHmac('sha256', secret)
    .update(`support-ticket:${ticket.tenantId}:${ticket.id}:${ticket.linkSalt}`)
    .digest('base64url');
}

export function tokenMatches(secret: string, ticket: Ticket, token: string): boolean {
  const expected = Buffer.from(ticketToken(secret, ticket));
  const given = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
