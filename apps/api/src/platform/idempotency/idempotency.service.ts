import { Inject, Injectable } from '@nestjs/common';
import {
  claimIdempotencyKey,
  completeIdempotencyKey,
  createTenantDb,
  releaseIdempotencyKey,
  type IdempotencyClaim,
  type IdempotencyKeyRef,
  type TenantDb,
} from '@storeforge/db';
import type pg from 'pg';
import { PG_POOL } from '../db/index.js';
import { CLOCK, type Clock } from './clock.js';

/**
 * Stores `Idempotency-Key` claims and responses in `app.idempotency_key`, each call in its own
 * short tenant transaction so a claim is visible to a concurrent repeat at once.
 */
@Injectable()
export class IdempotencyService {
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  claim(ref: IdempotencyKeyRef): Promise<IdempotencyClaim> {
    return this.tenantDb.run({ tenantId: ref.tenantId }, (tx) =>
      claimIdempotencyKey(tx, { ...ref, now: this.clock.now() }),
    );
  }

  complete(
    ref: IdempotencyKeyRef,
    responseStatus: number,
    responseBody: unknown,
  ): Promise<boolean> {
    return this.tenantDb.run({ tenantId: ref.tenantId }, (tx) =>
      completeIdempotencyKey(tx, { ...ref, responseStatus, responseBody }),
    );
  }

  release(ref: IdempotencyKeyRef): Promise<boolean> {
    return this.tenantDb.run({ tenantId: ref.tenantId }, (tx) => releaseIdempotencyKey(tx, ref));
  }
}
