import { Logger } from '@nestjs/common';
import {
  auditLog,
  createTenantDb,
  invitation,
  isUuid,
  member,
  organization,
  rateLimit,
  tenantSettings,
  user,
  uuidv7,
  type Db,
} from '@storeforge/db';
import { and, eq, gt, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import type pg from 'pg';

const logger = new Logger('StaffAuth');

export interface Membership {
  memberId: string;
  organizationId: string;
  userId: string;
  role: string;
}

export interface ThrottleResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

/**
 * The queries our own auth layer runs next to Better Auth: membership lookups for the guards
 * and hooks, the per-account sign-in counter and audit rows. Global staff tables go through the
 * unscoped Db; audit rows are tenant rows and go through TenantDb.
 */
export class StaffStore {
  private readonly tenantDb;

  constructor(
    private readonly db: Db,
    pool: pg.Pool,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  async membership(userId: string, organizationId: string): Promise<Membership | undefined> {
    if (!isUuid(userId) || !isUuid(organizationId)) return undefined;
    const rows = await this.db
      .select({
        memberId: member.id,
        organizationId: member.organizationId,
        userId: member.userId,
        role: member.role,
      })
      .from(member)
      .where(and(eq(member.userId, userId), eq(member.organizationId, organizationId)))
      .limit(1);
    return rows[0];
  }

  async memberById(memberId: string): Promise<Membership | undefined> {
    if (!isUuid(memberId)) return undefined;
    const rows = await this.db
      .select({
        memberId: member.id,
        organizationId: member.organizationId,
        userId: member.userId,
        role: member.role,
      })
      .from(member)
      .where(eq(member.id, memberId))
      .limit(1);
    return rows[0];
  }

  async memberByEmail(email: string, organizationId: string): Promise<Membership | undefined> {
    if (!isUuid(organizationId)) return undefined;
    const rows = await this.db
      .select({
        memberId: member.id,
        organizationId: member.organizationId,
        userId: member.userId,
        role: member.role,
      })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(and(eq(member.organizationId, organizationId), eq(user.email, email.toLowerCase())))
      .limit(1);
    return rows[0];
  }

  async business(organizationId: string) {
    if (!isUuid(organizationId)) return undefined;
    const rows = await this.db
      .select({ id: organization.id, name: organization.name, slug: organization.slug })
      .from(organization)
      .where(eq(organization.id, organizationId))
      .limit(1);
    return rows[0];
  }

  /** The store's currency (a tenant row, read under RLS), or null before settings exist. */
  async currency(organizationId: string): Promise<string | null> {
    const [row] = await this.tenantDb.run({ tenantId: organizationId }, (tx) =>
      tx.select({ currency: tenantSettings.currency }).from(tenantSettings).limit(1),
    );
    return row?.currency ?? null;
  }

  /** True when the address has a pending, unexpired invitation to any business. */
  async hasPendingInvitation(email: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: invitation.id })
      .from(invitation)
      .where(
        and(
          eq(sql`lower(${invitation.email})`, email.toLowerCase()),
          eq(invitation.status, 'pending'),
          gt(invitation.expiresAt, new Date()),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  /**
   * One step of a fixed-window counter in the shared rate_limit table, atomic in one statement,
   * so the limit holds across api instances. The key holds a SHA-256 of the account email, never
   * the address itself.
   */
  async consumeAccountAttempt(
    email: string,
    rule: { windowSeconds: number; max: number },
  ): Promise<ThrottleResult> {
    const key = `staff-sign-in:${createHash('sha256').update(email.trim().toLowerCase()).digest('hex')}`;
    const now = Date.now();
    const windowStart = now - rule.windowSeconds * 1000;
    const rows = await this.db
      .insert(rateLimit)
      .values({ id: uuidv7(), key, count: 1, lastRequest: now })
      .onConflictDoUpdate({
        target: rateLimit.key,
        set: {
          count: sql`case when ${rateLimit.lastRequest} <= ${windowStart} then 1 else ${rateLimit.count} + 1 end`,
          lastRequest: sql`case when ${rateLimit.lastRequest} <= ${windowStart} then ${now} else ${rateLimit.lastRequest} end`,
        },
      })
      .returning({ count: rateLimit.count, start: rateLimit.lastRequest });
    const { count, start } = rows[0]!;
    return {
      allowed: count <= rule.max,
      retryAfterSeconds: Math.max(1, Math.ceil((start + rule.windowSeconds * 1000 - now) / 1000)),
    };
  }

  /**
   * Appends one audit row in the business's tenant. A failure is logged, not thrown: the audited
   * change has already happened in Better Auth's own write.
   */
  async audit(entry: {
    tenantId: string;
    actorUserId?: string | undefined;
    action: string;
    entityType: string;
    entityId?: string | undefined;
    data?: Record<string, unknown>;
  }): Promise<void> {
    if (!isUuid(entry.tenantId)) return;
    const actorUserId = entry.actorUserId && isUuid(entry.actorUserId) ? entry.actorUserId : null;
    try {
      await this.tenantDb.run(
        { tenantId: entry.tenantId, userId: actorUserId ?? undefined },
        async (tx) => {
          await tx.insert(auditLog).values({
            tenantId: entry.tenantId,
            actorUserId,
            action: entry.action,
            entityType: entry.entityType,
            entityId: entry.entityId ?? null,
            data: entry.data ?? {},
          });
        },
      );
    } catch (err) {
      logger.error(
        `Audit write failed for ${entry.action}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
