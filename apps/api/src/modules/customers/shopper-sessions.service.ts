import { Inject, Injectable } from '@nestjs/common';
import type { ShopperDevice } from '@storeforge/contracts';
import { createTenantDb, customer, customerSession, type TenantDb } from '@storeforge/db';
import { and, desc, eq, gt, inArray, isNull, ne, type SQL } from 'drizzle-orm';
import type { Request } from 'express';
import type pg from 'pg';
import { PG_POOL } from '../../platform/db/index.js';
import { auditCustomer } from './audit.js';
import { ShopperClock } from './clock.js';
import { SESSION_IDLE_MS } from './limits.js';
import { sessionTokensOf } from './request-tokens.js';
import { tokenHash } from './secrets.js';

/** The signed-in shopper of a request. */
export interface Shopper {
  tenantId: string;
  customerId: string;
  /** Null for an account made with a phone number that has not added an address. */
  email: string | null;
  /** The session making the request. */
  sessionId: string;
}

/**
 * Who a storefront request is from. Public facade for other modules: a route a guest may also
 * call (the cart, checkout) asks {@link identify}; a route that needs an account uses
 * `@ShopperRoute()`.
 */
@Injectable()
export class ShopperSessions {
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly clock: ShopperClock,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  /**
   * The shopper the request's cookie or bearer token belongs to at this store, or null. A live
   * session is marked as used, which restarts its idle time. A token of another store is not
   * visible here (row-level security).
   */
  async identify(tenantId: string, req: Pick<Request, 'headers'>): Promise<Shopper | null> {
    // As authentication.md: one token per request, the cookie if there is one.
    const token = sessionTokensOf(req)[0];
    if (!token) return null;
    const now = this.clock.now();
    return this.tenantDb.run({ tenantId }, async (tx) => {
      const sessions = await tx
        .update(customerSession)
        .set({ lastSeenAt: new Date(now) })
        .where(
          and(
            eq(customerSession.tenantId, tenantId),
            eq(customerSession.tokenHash, tokenHash(token)),
            isNull(customerSession.revokedAt),
            gt(customerSession.expiresAt, new Date(now)),
            gt(customerSession.lastSeenAt, new Date(now - SESSION_IDLE_MS)),
          ),
        )
        .returning({ id: customerSession.id, customerId: customerSession.customerId });
      const session = sessions[0];
      if (!session) return null;
      const rows = await tx
        .select({ email: customer.email })
        .from(customer)
        .where(and(eq(customer.tenantId, tenantId), eq(customer.id, session.customerId)))
        .limit(1);
      return rows[0]
        ? {
            tenantId,
            customerId: session.customerId,
            email: rows[0].email,
            sessionId: session.id,
          }
        : null;
    });
  }

  /** Sign-out: every session the request carries is revoked on the server. */
  async revoke(tenantId: string, req: Pick<Request, 'headers'>): Promise<void> {
    const hashes = sessionTokensOf(req).map(tokenHash);
    if (hashes.length === 0) return;
    await this.tenantDb.run({ tenantId }, async (tx) => {
      const revoked = await tx
        .update(customerSession)
        .set({ revokedAt: new Date(this.clock.now()) })
        .where(
          and(
            eq(customerSession.tenantId, tenantId),
            inArray(customerSession.tokenHash, hashes),
            isNull(customerSession.revokedAt),
          ),
        )
        .returning({ customerId: customerSession.customerId });
      for (const { customerId } of revoked) {
        await auditCustomer(tx, tenantId, 'customer.signed_out', customerId);
      }
    });
  }

  /** The shopper's live sessions, the one used last first. */
  async devices(shopper: Shopper): Promise<ShopperDevice[]> {
    const now = this.clock.now();
    const rows = await this.tenantDb.run({ tenantId: shopper.tenantId }, (tx) =>
      tx
        .select()
        .from(customerSession)
        .where(this.live(shopper, now))
        .orderBy(desc(customerSession.lastSeenAt)),
    );
    return rows.map((row) => ({
      id: row.id,
      userAgent: row.userAgent,
      signedInAt: row.createdAt.toISOString(),
      lastSeenAt: row.lastSeenAt.toISOString(),
      current: row.id === shopper.sessionId,
    }));
  }

  /** Signs out one of the shopper's own sessions; false when there is no such live session. */
  async signOut(shopper: Shopper, sessionId: string): Promise<boolean> {
    return (await this.end(shopper, eq(customerSession.id, sessionId))) > 0;
  }

  /** Signs out every session but the one making the request. */
  async signOutOthers(shopper: Shopper): Promise<void> {
    await this.end(shopper, ne(customerSession.id, shopper.sessionId));
  }

  private live({ tenantId, customerId }: Shopper, now: number) {
    return and(
      eq(customerSession.tenantId, tenantId),
      eq(customerSession.customerId, customerId),
      isNull(customerSession.revokedAt),
      gt(customerSession.expiresAt, new Date(now)),
      gt(customerSession.lastSeenAt, new Date(now - SESSION_IDLE_MS)),
    );
  }

  private end(shopper: Shopper, which: SQL): Promise<number> {
    const now = this.clock.now();
    const { tenantId, customerId } = shopper;
    return this.tenantDb.run({ tenantId }, async (tx) => {
      const ended = await tx
        .update(customerSession)
        .set({ revokedAt: new Date(now) })
        .where(and(this.live(shopper, now), which))
        .returning({ id: customerSession.id });
      if (ended.length > 0) {
        await auditCustomer(tx, tenantId, 'customer.sessions_revoked', customerId, {
          count: ended.length,
        });
      }
      return ended.length;
    });
  }
}
