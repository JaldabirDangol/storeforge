/**
 * The points ledger. Every function runs in the caller's tenant transaction and locks the
 * account row before it reads a balance, so two requests cannot spend the same points.
 *
 * A balance is the sum of the entries. `remaining` on a credit is what of it is still unspent,
 * oldest expiry first; a balance below zero is a debt the next credit pays off.
 */
import { loyaltyAccount, loyaltyEntry, type LoyaltyEntryType, type TenantTx } from '@storeforge/db';
import { and, asc, eq, gt, lte, sql } from 'drizzle-orm';
import { randomInt } from 'node:crypto';

/** No 0/O or 1/I, which people mistype. */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const newCode = () =>
  Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

/**
 * The shopper's account, made if needed and locked until commit. `no key update` lets other
 * rows point at it meanwhile.
 */
export async function lockAccount(tx: TenantTx, tenantId: string, customerId: string) {
  await tx
    .insert(loyaltyAccount)
    .values({ tenantId, customerId, referralCode: newCode() })
    .onConflictDoNothing({ target: [loyaltyAccount.tenantId, loyaltyAccount.customerId] });
  const [row] = await tx
    .select()
    .from(loyaltyAccount)
    .where(eq(loyaltyAccount.customerId, customerId))
    .for('no key update');
  return row!;
}

export async function balanceOf(tx: TenantTx, customerId: string): Promise<number> {
  const [row] = await tx
    .select({ total: sql<number>`coalesce(sum(${loyaltyEntry.points}), 0)`.mapWith(Number) })
    .from(loyaltyEntry)
    .where(eq(loyaltyEntry.customerId, customerId));
  return row!.total;
}

interface Entry {
  tenantId: string;
  customerId: string;
  type: LoyaltyEntryType;
  /** Always positive here; {@link debit} writes it negative. */
  points: number;
  orderId?: string | null;
  expiresAt?: Date | null;
  /** Staff's reason, on an `adjust`. */
  note?: string | null;
}

/** Gives points. The account must be locked. */
export async function credit(tx: TenantTx, entry: Entry): Promise<void> {
  if (entry.points <= 0) return;
  const debt = Math.max(0, -(await balanceOf(tx, entry.customerId)));
  await tx.insert(loyaltyEntry).values({
    ...entry,
    orderId: entry.orderId ?? null,
    expiresAt: entry.expiresAt ?? null,
    note: entry.note ?? null,
    remaining: Math.max(0, entry.points - debt),
  });
}

/**
 * Takes points: first from what `entry.orderId` gave, then from what expires soonest. What the
 * unspent credits cannot cover leaves the balance below zero; a caller that must not do that
 * checks the balance first. A `redeem` records the earliest expiry it spent. The account must be
 * locked.
 */
export async function debit(tx: TenantTx, entry: Entry): Promise<void> {
  if (entry.points <= 0) return;
  const lots = await tx
    .select()
    .from(loyaltyEntry)
    .where(and(eq(loyaltyEntry.customerId, entry.customerId), gt(loyaltyEntry.remaining, 0)))
    .orderBy(
      sql`${loyaltyEntry.orderId} is not distinct from ${entry.orderId ?? null}::uuid desc`,
      sql`${loyaltyEntry.expiresAt} asc nulls last`,
      asc(loyaltyEntry.id),
    );
  let left = entry.points;
  let earliest: Date | null = null;
  for (const lot of lots) {
    if (left === 0) break;
    const taken = Math.min(left, lot.remaining);
    left -= taken;
    if (lot.expiresAt && (!earliest || lot.expiresAt < earliest)) earliest = lot.expiresAt;
    await tx
      .update(loyaltyEntry)
      .set({ remaining: lot.remaining - taken })
      .where(eq(loyaltyEntry.id, lot.id));
  }
  await tx.insert(loyaltyEntry).values({
    ...entry,
    points: -entry.points,
    orderId: entry.orderId ?? null,
    expiresAt: entry.type === 'redeem' ? earliest : null,
    note: entry.note ?? null,
    remaining: 0,
  });
}

/** Writes off what is past its date. The account must be locked. */
export async function expire(tx: TenantTx, tenantId: string, customerId: string): Promise<void> {
  const due = await tx
    .select()
    .from(loyaltyEntry)
    .where(
      and(
        eq(loyaltyEntry.customerId, customerId),
        gt(loyaltyEntry.remaining, 0),
        lte(loyaltyEntry.expiresAt, new Date()),
      ),
    );
  for (const lot of due) {
    await tx.update(loyaltyEntry).set({ remaining: 0 }).where(eq(loyaltyEntry.id, lot.id));
    await tx.insert(loyaltyEntry).values({
      tenantId,
      customerId,
      type: 'expire',
      points: -lot.remaining,
      remaining: 0,
    });
  }
}
