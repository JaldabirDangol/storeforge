import { Inject, Injectable } from '@nestjs/common';
import type { BlockContactRequest, BlockedContact } from '@storeforge/contracts';
import {
  auditLog,
  blockedContact,
  createTenantDb,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, desc, eq, or } from 'drizzle-orm';
import type pg from 'pg';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import * as problems from './problems.js';

/**
 * The form a phone or email is stored and compared in: a phone by its last ten digits, so
 * `+977 98...` and `98...` are one number, and an email without case.
 */
export function blockedValue(kind: 'phone' | 'email', value: string): string {
  return kind === 'phone' ? value.replace(/\D/g, '').slice(-10) : value.trim().toLowerCase();
}

/** Whether the store refuses an order with these details. Call it inside the order's transaction. */
export async function isBlocked(
  tx: TenantTx,
  who: { email: string; phone: string },
): Promise<boolean> {
  const match = (kind: 'phone' | 'email') =>
    and(eq(blockedContact.kind, kind), eq(blockedContact.value, blockedValue(kind, who[kind])));
  const rows = await tx
    .select({ id: blockedContact.id })
    .from(blockedContact)
    .where(or(match('phone'), match('email')))
    .limit(1);
  return rows.length > 0;
}

type Row = typeof blockedContact.$inferSelect;
const toContact = (row: Row): BlockedContact => ({
  id: row.id,
  kind: row.kind,
  value: row.value,
  createdAt: row.createdAt.toISOString(),
});

@Injectable()
export class BlockedContactsService {
  private readonly tenantDb: TenantDb;

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
    this.tenantDb = createTenantDb(pool);
  }

  async list(ctx: TenantContextOf): Promise<{ data: BlockedContact[] }> {
    // A shop blocks a handful of senders; the newest 500 are more than a screen needs.
    const rows = await this.tenantDb.run(ctx, (tx) =>
      tx.select().from(blockedContact).orderBy(desc(blockedContact.createdAt)).limit(500),
    );
    return { data: rows.map(toContact) };
  }

  /** Blocking what is already blocked returns the existing entry. */
  async block(ctx: TenantContextOf, input: BlockContactRequest): Promise<BlockedContact> {
    const value = blockedValue(input.kind, input.value);
    return this.tenantDb.run(ctx, async (tx) => {
      const [created] = await tx
        .insert(blockedContact)
        .values({ tenantId: ctx.tenantId, kind: input.kind, value, createdByUserId: ctx.userId })
        .onConflictDoNothing()
        .returning();
      if (created) {
        await this.audit(tx, ctx, 'contact.block', created);
        return toContact(created);
      }
      const [existing] = await tx
        .select()
        .from(blockedContact)
        .where(and(eq(blockedContact.kind, input.kind), eq(blockedContact.value, value)));
      return toContact(existing!);
    });
  }

  async unblock(ctx: TenantContextOf, id: string): Promise<void> {
    await this.tenantDb.run(ctx, async (tx) => {
      const [row] = await tx.delete(blockedContact).where(eq(blockedContact.id, id)).returning();
      if (!row) throw problems.blockedContactNotFound();
      await this.audit(tx, ctx, 'contact.unblock', row);
    });
  }

  // The number or address stays out of the audit data: it is personal.
  private async audit(tx: TenantTx, ctx: TenantContextOf, action: string, row: Row) {
    await tx.insert(auditLog).values({
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action,
      entityType: 'blocked_contact',
      entityId: row.id,
      data: { kind: row.kind },
    });
  }
}
