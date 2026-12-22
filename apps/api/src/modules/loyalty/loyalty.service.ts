import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type {
  AdminLoyaltyAccount,
  LoyaltyAdjust,
  LoyaltySettings,
  StoreLoyalty,
} from '@storeforge/contracts';
import {
  auditLog,
  createTenantDb,
  customer,
  loyaltyAccount,
  loyaltyEntry,
  loyaltyOrder,
  loyaltyProgram,
  order,
  referral,
  tenantSettings,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, count, desc, eq, gt, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import type pg from 'pg';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { ShopperErasureHooks, type Shopper } from '../customers/index.js';
import { hasDeliveredOrder } from './checkout.js';
import { balanceOf, credit, debit, lockAccount } from './ledger.js';
import { settle } from './orders.js';
import * as problems from './problems.js';
import { programOf, referralsOn } from './program.js';

/** The shopper's points page, the store's rules, and account deletion. */
@Injectable()
export class LoyaltyService implements OnModuleInit {
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly erasures: ShopperErasureHooks,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  onModuleInit(): void {
    this.erasures.register({
      // Points are forfeited; they never stand in the way of deleting an account.
      check: () => Promise.resolve(),
      erase: (tx, shopper) => this.erase(tx, shopper),
    });
  }

  settings(ctx: TenantContextOf): Promise<LoyaltySettings> {
    return this.tenantDb.run(ctx, (tx) => programOf(tx));
  }

  save(ctx: TenantContextOf, input: LoyaltySettings): Promise<LoyaltySettings> {
    return this.tenantDb.run(ctx, async (tx) => {
      await tx
        .insert(loyaltyProgram)
        .values({ tenantId: ctx.tenantId, ...input })
        .onConflictDoUpdate({
          target: loyaltyProgram.tenantId,
          set: { ...input, updatedAt: new Date() },
        });
      await tx.insert(auditLog).values({
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'loyalty.settings',
        entityType: 'loyalty_program',
        entityId: ctx.tenantId,
        data: { ...input },
      });
      return input;
    });
  }

  /** A customer's balance and newest entries, for staff. */
  account(ctx: TenantContextOf, customerId: string): Promise<AdminLoyaltyAccount> {
    return this.tenantDb.run(ctx, async (tx) => {
      await this.known(tx, customerId);
      if (!(await programOf(tx)).enabled) return { enabled: false, balance: 0, entries: [] };
      await settle(tx, ctx.tenantId, customerId);
      return this.ledgerOf(tx, customerId);
    });
  }

  /**
   * Adds points to a customer or takes some off, with the reason kept in the ledger and the audit
   * log. The account row is locked first, so two adjustments (or an adjustment and a checkout)
   * cannot both spend the same points; the balance never goes below zero.
   */
  adjust(
    ctx: TenantContextOf,
    customerId: string,
    input: LoyaltyAdjust,
  ): Promise<AdminLoyaltyAccount> {
    return this.tenantDb.run(ctx, async (tx) => {
      await this.known(tx, customerId);
      const program = await programOf(tx);
      if (!program.enabled) throw problems.programOff();
      // Locks the account and writes off what has expired, so the balance read is the real one.
      await settle(tx, ctx.tenantId, customerId);
      const balance = await balanceOf(tx, customerId);
      const entry = {
        tenantId: ctx.tenantId,
        customerId,
        type: 'adjust' as const,
        note: input.reason,
      };
      if (input.points > 0) {
        await credit(tx, {
          ...entry,
          points: input.points,
          expiresAt:
            program.expiryDays === null
              ? null
              : new Date(Date.now() + program.expiryDays * 86_400_000),
        });
      } else {
        if (-input.points > balance) throw problems.adjustmentTooLarge(balance);
        await debit(tx, { ...entry, points: -input.points });
      }
      await tx.insert(auditLog).values({
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'loyalty.adjust',
        entityType: 'customer',
        entityId: customerId,
        data: { points: input.points, reason: input.reason, balanceBefore: balance },
      });
      return this.ledgerOf(tx, customerId);
    });
  }

  private async known(tx: TenantTx, customerId: string): Promise<void> {
    const [row] = await tx
      .select({ id: customer.id })
      .from(customer)
      .where(eq(customer.id, customerId));
    if (!row) throw problems.customerNotFound();
  }

  private async ledgerOf(tx: TenantTx, customerId: string): Promise<AdminLoyaltyAccount> {
    const entries = await tx
      .select({ entry: loyaltyEntry, number: order.number })
      .from(loyaltyEntry)
      .leftJoin(order, eq(order.id, loyaltyEntry.orderId))
      .where(eq(loyaltyEntry.customerId, customerId))
      .orderBy(desc(loyaltyEntry.createdAt), desc(loyaltyEntry.id))
      .limit(100);
    return {
      enabled: true,
      balance: await balanceOf(tx, customerId),
      entries: entries.map(({ entry, number }) => ({
        type: entry.type,
        points: entry.points,
        orderNumber: number,
        note: entry.note,
        createdAt: entry.createdAt.toISOString(),
        expiresAt: entry.points > 0 ? (entry.expiresAt?.toISOString() ?? null) : null,
      })),
    };
  }

  /** The signed-in shopper's points and referral code, brought up to date. */
  mine(shopper: Shopper): Promise<StoreLoyalty> {
    const { tenantId, customerId } = shopper;
    return this.tenantDb.run({ tenantId }, async (tx) => {
      const program = await programOf(tx);
      if (!program.enabled) {
        return {
          enabled: false,
          balance: 0,
          value: null,
          pendingPoints: 0,
          nextExpiry: null,
          entries: [],
          referral: null,
        };
      }
      await settle(tx, tenantId, customerId);
      const [settings] = await tx
        .select({ currency: tenantSettings.currency })
        .from(tenantSettings);
      const money = (amount: number) => ({ amount, currency: settings!.currency });
      const balance = await balanceOf(tx, customerId);
      const [pending] = await tx
        .select({
          points: sql<number>`coalesce(sum(${loyaltyOrder.earnPoints}), 0)`.mapWith(Number),
        })
        .from(loyaltyOrder)
        .innerJoin(order, eq(order.id, loyaltyOrder.orderId))
        .where(
          and(
            eq(loyaltyOrder.customerId, customerId),
            isNull(loyaltyOrder.awardedAt),
            ne(order.status, 'cancelled'),
          ),
        );
      const [next] = await tx
        .select({
          at: loyaltyEntry.expiresAt,
          points: sql<number>`sum(${loyaltyEntry.remaining})`.mapWith(Number),
        })
        .from(loyaltyEntry)
        .where(
          and(
            eq(loyaltyEntry.customerId, customerId),
            gt(loyaltyEntry.remaining, 0),
            isNotNull(loyaltyEntry.expiresAt),
          ),
        )
        .groupBy(loyaltyEntry.expiresAt)
        .orderBy(loyaltyEntry.expiresAt)
        .limit(1);
      const entries = await tx
        .select({ entry: loyaltyEntry, number: order.number, owner: order.customerId })
        .from(loyaltyEntry)
        .leftJoin(order, eq(order.id, loyaltyEntry.orderId))
        .where(eq(loyaltyEntry.customerId, customerId))
        .orderBy(desc(loyaltyEntry.createdAt), desc(loyaltyEntry.id))
        .limit(50);
      return {
        enabled: true,
        balance,
        value: money(Math.max(0, balance) * program.pointValue),
        pendingPoints: pending!.points,
        nextExpiry: next?.at ? { points: next.points, at: next.at.toISOString() } : null,
        entries: entries.map(({ entry, number, owner }) => ({
          type: entry.type,
          points: entry.points,
          // Never the number of a friend's order.
          orderNumber: owner === customerId && entry.type !== 'referral' ? number : null,
          createdAt: entry.createdAt.toISOString(),
          expiresAt: entry.points > 0 ? (entry.expiresAt?.toISOString() ?? null) : null,
        })),
        referral: referralsOn(program)
          ? {
              ...(await this.referralCounts(tx, customerId)),
              code: (await hasDeliveredOrder(tx, customerId))
                ? (await lockAccount(tx, tenantId, customerId)).referralCode
                : null,
              referrerPoints: program.referrerPoints,
              friendPoints: program.friendPoints,
              minSubtotal: money(program.referralMinSubtotal),
            }
          : null,
      };
    });
  }

  private async referralCounts(tx: TenantTx, customerId: string) {
    const [row] = await tx
      .select({
        rewarded: count(referral.referrerAwardedAt),
        total: count(),
      })
      .from(referral)
      .where(and(eq(referral.referrerId, customerId), isNull(referral.voidedAt)));
    return { rewarded: row!.rewarded, pending: row!.total - row!.rewarded };
  }

  /**
   * Deletes the shopper's points, code and history. A referral stays for the other person, with
   * this side and the hashes of its contact details removed.
   */
  private async erase(tx: TenantTx, { customerId }: Shopper): Promise<void> {
    await tx.delete(loyaltyEntry).where(eq(loyaltyEntry.customerId, customerId));
    await tx.delete(loyaltyOrder).where(eq(loyaltyOrder.customerId, customerId));
    await tx.delete(loyaltyAccount).where(eq(loyaltyAccount.customerId, customerId));
    await tx.update(referral).set({ referrerId: null }).where(eq(referral.referrerId, customerId));
    await tx
      .update(referral)
      .set({ friendId: null, phoneKey: null, addressKey: null })
      .where(eq(referral.friendId, customerId));
  }
}
