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
  verification,
  type Db,
} from '@storeforge/db';
import { and, eq, gt, inArray, sql } from 'drizzle-orm';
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

export interface WindowCount {
  count: number;
  /** Until the window that `count` belongs to ends. */
  retryAfterSeconds: number;
}

/**
 * The queries our own auth layer runs next to Better Auth: membership lookups for the guards
 * and hooks, invitations, the sign-in counters and audit rows. Global staff tables go through the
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

  /**
   * The business to open a new session in: the user's only membership, or undefined when they
   * belong to none or to several (then they choose one with organization/set-active).
   */
  async onlyBusinessOf(userId: string): Promise<string | undefined> {
    if (!isUuid(userId)) return undefined;
    const rows = await this.db
      .select({ organizationId: member.organizationId })
      .from(member)
      .where(eq(member.userId, userId))
      .limit(2);
    return rows.length === 1 ? rows[0]!.organizationId : undefined;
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

  /** Whether the business makes two-factor sign-in compulsory for its staff. */
  async requiresTwoFactor(organizationId: string): Promise<boolean> {
    const [row] = await this.tenantDb.run({ tenantId: organizationId }, (tx) =>
      tx.select({ on: tenantSettings.requireTwoFactor }).from(tenantSettings).limit(1),
    );
    return row?.on === true;
  }

  /** True when `invitationId` is a pending, unexpired invitation to this address. */
  async isInvitationFor(invitationId: string, email: string): Promise<boolean> {
    if (!isUuid(invitationId)) return false;
    const rows = await this.db
      .select({ id: invitation.id })
      .from(invitation)
      .where(
        and(
          eq(invitation.id, invitationId),
          eq(sql`lower(${invitation.email})`, email.toLowerCase()),
          eq(invitation.status, 'pending'),
          gt(invitation.expiresAt, new Date()),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  /** The business's pending, unexpired invitations to this address. */
  async pendingInvitations(email: string, organizationId: string) {
    if (!isUuid(organizationId)) return [];
    return this.db
      .select({ id: invitation.id, role: invitation.role })
      .from(invitation)
      .where(
        and(
          eq(invitation.organizationId, organizationId),
          eq(sql`lower(${invitation.email})`, email.toLowerCase()),
          eq(invitation.status, 'pending'),
          gt(invitation.expiresAt, new Date()),
        ),
      );
  }

  /** Those of `ids` that are canceled by now. */
  async canceledAmong(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows = await this.db
      .select({ id: invitation.id })
      .from(invitation)
      .where(and(inArray(invitation.id, ids), eq(invitation.status, 'canceled')));
    return rows.map((r) => r.id);
  }

  /** Cancels every pending invitation this member sent for the business; returns their ids. */
  async cancelInvitationsSentBy(inviterId: string, organizationId: string): Promise<string[]> {
    if (!isUuid(inviterId) || !isUuid(organizationId)) return [];
    const rows = await this.db
      .update(invitation)
      .set({ status: 'canceled' })
      .where(
        and(
          eq(invitation.organizationId, organizationId),
          eq(invitation.inviterId, inviterId),
          eq(invitation.status, 'pending'),
        ),
      )
      .returning({ id: invitation.id });
    return rows.map((r) => r.id);
  }

  /** The address a password-reset token belongs to (read before the token is used up). */
  async emailOfResetToken(token: string): Promise<string | undefined> {
    const [row] = await this.db
      .select({ userId: verification.value })
      .from(verification)
      .where(eq(verification.identifier, `reset-password:${token}`))
      .limit(1);
    if (!row || !isUuid(row.userId)) return undefined;
    const [found] = await this.db
      .select({ email: user.email })
      .from(user)
      .where(eq(user.id, row.userId))
      .limit(1);
    return found?.email;
  }

  /**
   * Records something that happened to an account, not to a business (a failed sign-in, a
   * lockout): one row in each business the account belongs to. Unknown addresses belong to none.
   */
  async auditAccount(
    email: string,
    action: string,
    data: Record<string, unknown> = {},
  ): Promise<void> {
    try {
      const rows = await this.db
        .select({ userId: user.id, tenantId: member.organizationId })
        .from(user)
        .innerJoin(member, eq(member.userId, user.id))
        .where(eq(user.email, email.trim().toLowerCase()));
      for (const { userId, tenantId } of rows) {
        await this.audit({ tenantId, action, entityType: 'user', entityId: userId, data });
      }
    } catch (err) {
      logger.error(
        `Audit write failed for ${action}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /** As {@link auditAccount}, for an account known by id. */
  async auditUser(
    userId: string,
    action: string,
    data: Record<string, unknown> = {},
  ): Promise<void> {
    if (!isUuid(userId)) return;
    try {
      const rows = await this.db
        .select({ tenantId: member.organizationId })
        .from(member)
        .where(eq(member.userId, userId));
      for (const { tenantId } of rows) {
        await this.audit({
          tenantId,
          actorUserId: userId,
          action,
          entityType: 'user',
          entityId: userId,
          data,
        });
      }
    } catch (err) {
      logger.error(
        `Audit write failed for ${action}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * One step of a fixed-window counter in the shared rate_limit table, atomic in one statement,
   * so a limit holds across api instances. `key` must not hold personal data.
   */
  async countInWindow(key: string, windowSeconds: number): Promise<WindowCount> {
    const now = Date.now();
    const windowStart = now - windowSeconds * 1000;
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
      count,
      retryAfterSeconds: Math.max(1, Math.ceil((start + windowSeconds * 1000 - now) / 1000)),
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
