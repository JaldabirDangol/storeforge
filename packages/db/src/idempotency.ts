import { and, eq, sql } from 'drizzle-orm';
import { idempotencyKey } from './schema/idempotency-key.js';
import type { TenantTx } from './tenant-db.js';

/** How long a key and its stored response live (API conventions: 24 hours). */
export const IDEMPOTENCY_KEY_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * How long an `in_progress` claim blocks repeats before it counts as abandoned (the process
 * died mid-request). Longer than any request may run, so a slow request is never run twice.
 */
export const IDEMPOTENCY_LOCK_MS = 5 * 60 * 1000;

export interface IdempotencyKeyRef {
  tenantId: string;
  key: string;
  /** SHA-256 hex of the request; a repeat must match it. */
  requestHash: string;
}

export interface ClaimOptions extends IdempotencyKeyRef {
  /** The current time, injectable so expiry is tested without waiting. */
  now: Date;
  ttlMs?: number;
  lockMs?: number;
}

export type IdempotencyClaim =
  /** The caller owns the key and must complete or release it. */
  | { outcome: 'claimed' }
  /** A completed request with the same hash: send its stored response. */
  | { outcome: 'replay'; responseStatus: number; responseBody: unknown }
  /** The key was used for a different request within its lifetime. */
  | { outcome: 'mismatch' }
  /** A request with this key is still running. */
  | { outcome: 'in_progress' };

/**
 * Claims a key for one request, or reports what already holds it. Run it in its own short
 * `TenantDb.run` transaction so the claim is visible to concurrent requests at once: a second
 * request with the same key waits on the primary key until the first claim commits, then sees it.
 *
 * An existing row is taken over only when it has expired, or when it is an abandoned
 * `in_progress` claim (past `locked_until`) for the same request.
 */
export async function claimIdempotencyKey(
  tx: TenantTx,
  options: ClaimOptions,
): Promise<IdempotencyClaim> {
  const { tenantId, key, requestHash, now } = options;
  const lockedUntil = new Date(now.getTime() + (options.lockMs ?? IDEMPOTENCY_LOCK_MS));
  const expiresAt = new Date(now.getTime() + (options.ttlMs ?? IDEMPOTENCY_KEY_TTL_MS));
  const nowSql = sql`${now.toISOString()}::timestamptz`;

  const claimed = await tx
    .insert(idempotencyKey)
    .values({
      tenantId,
      key,
      requestHash,
      status: 'in_progress',
      lockedUntil,
      createdAt: now,
      expiresAt,
    })
    .onConflictDoUpdate({
      target: [idempotencyKey.tenantId, idempotencyKey.key],
      set: {
        requestHash: sql`excluded.request_hash`,
        status: sql`excluded.status`,
        responseStatus: sql`null`,
        responseBody: sql`null`,
        lockedUntil: sql`excluded.locked_until`,
        createdAt: sql`excluded.created_at`,
        expiresAt: sql`excluded.expires_at`,
      },
      setWhere: sql`${idempotencyKey.expiresAt} <= ${nowSql}
        OR (${idempotencyKey.status} = 'in_progress'
            AND ${idempotencyKey.lockedUntil} <= ${nowSql}
            AND ${idempotencyKey.requestHash} = excluded.request_hash)`,
    })
    .returning({ key: idempotencyKey.key });
  if (claimed.length > 0) return { outcome: 'claimed' };

  const [row] = await tx
    .select({
      requestHash: idempotencyKey.requestHash,
      status: idempotencyKey.status,
      responseStatus: idempotencyKey.responseStatus,
      responseBody: idempotencyKey.responseBody,
    })
    .from(idempotencyKey)
    .where(and(eq(idempotencyKey.tenantId, tenantId), eq(idempotencyKey.key, key)));
  if (!row) {
    // Not reachable under RLS with the tenant set: the conflict proved the row exists.
    throw new Error('idempotency key conflicted but is not visible');
  }
  if (row.requestHash !== requestHash) return { outcome: 'mismatch' };
  if (row.status === 'completed' && row.responseStatus !== null) {
    return {
      outcome: 'replay',
      responseStatus: row.responseStatus,
      responseBody: row.responseBody,
    };
  }
  return { outcome: 'in_progress' };
}

/** Stores the response of a claimed key; repeats get it back until the key expires. */
export async function completeIdempotencyKey(
  tx: TenantTx,
  ref: IdempotencyKeyRef & { responseStatus: number; responseBody: unknown },
): Promise<boolean> {
  const rows = await tx
    .update(idempotencyKey)
    .set({
      status: 'completed',
      responseStatus: ref.responseStatus,
      responseBody: ref.responseBody ?? null,
    })
    .where(matching(ref))
    .returning({ key: idempotencyKey.key });
  return rows.length > 0;
}

/**
 * Frees a claimed key after the request failed, so the client may retry with the same key.
 * Errors are not stored: only a successful response is replayed.
 */
export async function releaseIdempotencyKey(
  tx: TenantTx,
  ref: IdempotencyKeyRef,
): Promise<boolean> {
  const rows = await tx
    .delete(idempotencyKey)
    .where(matching(ref))
    .returning({ key: idempotencyKey.key });
  return rows.length > 0;
}

function matching(ref: IdempotencyKeyRef) {
  return and(
    eq(idempotencyKey.tenantId, ref.tenantId),
    eq(idempotencyKey.key, ref.key),
    eq(idempotencyKey.requestHash, ref.requestHash),
    eq(idempotencyKey.status, 'in_progress'),
  );
}
