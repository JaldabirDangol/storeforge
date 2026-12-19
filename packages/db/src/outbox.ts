import { and, asc, eq, inArray, lte, or, sql } from 'drizzle-orm';
import { outbox } from './schema/outbox.js';
import type {
  OutboxKind,
  OutboxPayload,
  PlatformOutboxKind,
  TenantOutboxKind,
} from './schema/outbox.js';
import type { Db, TenantTx } from './tenant-db.js';
import { uuidv7 } from './uuidv7.js';

/** A database handle or a transaction: anything that can run the core query builder. */
type Executor = Db | TenantTx;

/**
 * One message to enqueue. Platform mail has no tenant and is written through the unscoped `Db`;
 * tenant mail names its tenant and must be written inside `TenantDb.run` for that tenant (RLS
 * rejects it otherwise).
 */
export type OutboxMessage =
  | { kind: PlatformOutboxKind; tenantId?: undefined; payload: OutboxPayload }
  | { kind: TenantOutboxKind; tenantId: string; payload: OutboxPayload };

/**
 * Writes one message, due at once. Run it in the transaction that causes the mail, so the mail
 * exists exactly when that change commits. Returns the new row's id (made here: the api cannot
 * read outbox rows, so it cannot use RETURNING).
 */
export async function enqueueOutbox(
  tx: Executor,
  message: OutboxMessage,
  now: Date = new Date(),
): Promise<string> {
  const id = uuidv7();
  await tx.insert(outbox).values({
    id,
    tenantId: message.tenantId ?? null,
    kind: message.kind,
    payload: message.payload,
    status: 'pending',
    attempts: 0,
    nextAttemptAt: now,
    createdAt: now,
  });
  return id;
}

/** A row the worker has claimed. `attempts` already counts this attempt and fences the claim. */
export interface ClaimedOutboxMessage {
  id: string;
  tenantId: string | null;
  kind: OutboxKind;
  payload: OutboxPayload;
  attempts: number;
}

export interface ClaimOutboxOptions {
  /** The current time, injectable so retries and leases are tested without waiting. */
  now: Date;
  /** At most this many rows. */
  limit: number;
  /** How long the claim holds the row before another worker may claim it again. */
  leaseMs: number;
}

/**
 * Claims due rows for the worker (connected as app_worker): pending rows whose time has come, and
 * `sending` rows whose lease ran out (their worker died). One statement:
 *
 *   UPDATE outbox SET status = 'sending', attempts = attempts + 1, locked_until = now + lease
 *    WHERE id IN (SELECT id ... ORDER BY next_attempt_at LIMIT n FOR UPDATE SKIP LOCKED)
 *
 * Concurrent claimers skip each other's locked rows instead of waiting, and never get the same
 * row. The claim commits at once, so no transaction stays open while the mail is sent.
 */
export async function claimOutbox(
  db: Executor,
  { now, limit, leaseMs }: ClaimOutboxOptions,
): Promise<ClaimedOutboxMessage[]> {
  const due = db
    .select({ id: outbox.id })
    .from(outbox)
    .where(
      or(
        and(eq(outbox.status, 'pending'), lte(outbox.nextAttemptAt, now)),
        and(eq(outbox.status, 'sending'), lte(outbox.lockedUntil, now)),
      ),
    )
    .orderBy(asc(outbox.nextAttemptAt))
    .limit(limit)
    .for('update', { skipLocked: true });

  const rows = await db
    .update(outbox)
    .set({
      status: 'sending',
      attempts: sql`${outbox.attempts} + 1`,
      lockedUntil: new Date(now.getTime() + leaseMs),
    })
    .where(inArray(outbox.id, due))
    .returning({
      id: outbox.id,
      tenantId: outbox.tenantId,
      kind: outbox.kind,
      payload: outbox.payload,
      attempts: outbox.attempts,
    });

  return rows.map(({ payload, ...row }) => {
    // Not reachable: outbox_status_check keeps the payload while a row is pending or sending.
    if (!payload) throw new Error(`outbox row ${row.id} was claimed without a payload`);
    return { ...row, payload };
  });
}

/** Identifies one claim: the row and the attempt number it was claimed with. */
export interface OutboxClaimRef {
  id: string;
  attempts: number;
}

/** Only the claim that is still current may record its outcome (a later claim fences it out). */
function stillClaimed(ref: OutboxClaimRef) {
  return and(
    eq(outbox.id, ref.id),
    eq(outbox.status, 'sending'),
    eq(outbox.attempts, ref.attempts),
  );
}

/**
 * Marks a claimed row sent and clears its payload (the address and the one-time link). Returns
 * false when the claim was no longer current.
 */
export async function markOutboxSent(
  db: Executor,
  ref: OutboxClaimRef & { now: Date },
): Promise<boolean> {
  const rows = await db
    .update(outbox)
    .set({ status: 'sent', sentAt: ref.now, payload: null, lockedUntil: null, lastError: null })
    .where(stillClaimed(ref))
    .returning({ id: outbox.id });
  return rows.length > 0;
}

/**
 * Records a failed attempt. With `retryAt` the row goes back to pending until then; without it the
 * worker gives up: the row becomes `dead` and its payload is cleared. `error` must already be
 * redacted. Returns false when the claim was no longer current.
 */
export async function markOutboxFailed(
  db: Executor,
  ref: OutboxClaimRef & { error: string; retryAt: Date | null },
): Promise<boolean> {
  const set =
    ref.retryAt === null
      ? { status: 'dead' as const, payload: null, lockedUntil: null, lastError: ref.error }
      : {
          status: 'pending' as const,
          nextAttemptAt: ref.retryAt,
          lockedUntil: null,
          lastError: ref.error,
        };
  const rows = await db
    .update(outbox)
    .set(set)
    .where(stillClaimed(ref))
    .returning({ id: outbox.id });
  return rows.length > 0;
}

/**
 * Hands a claimed row back untried (the worker is stopping before it got to it): pending again,
 * due at once, and the attempt it was claimed with is not counted. Returns false when the claim
 * was no longer current.
 */
export async function releaseOutboxClaim(db: Executor, ref: OutboxClaimRef): Promise<boolean> {
  const rows = await db
    .update(outbox)
    .set({ status: 'pending', attempts: sql`${outbox.attempts} - 1`, lockedUntil: null })
    .where(stillClaimed(ref))
    .returning({ id: outbox.id });
  return rows.length > 0;
}
