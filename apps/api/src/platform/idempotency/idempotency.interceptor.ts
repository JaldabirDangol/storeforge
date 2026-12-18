import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  Logger,
  type NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  IDEMPOTENCY_KEY_HEADER,
  IDEMPOTENCY_KEY_PATTERN,
  IDEMPOTENT_REPLAYED_HEADER,
} from '@storeforge/contracts';
import type { IdempotencyKeyRef } from '@storeforge/db';
import type { Request, Response } from 'express';
import { type Observable, catchError, concatMap, from, of, throwError } from 'rxjs';
import { ProblemException } from '../http/problem.exception.js';
import { requestContextOf } from '../http/request-context.js';
import { IDEMPOTENT_METADATA } from './idempotent.decorator.js';
import { IdempotencyService } from './idempotency.service.js';
import { hashIdempotentRequest } from './request-hash.js';

/**
 * Applies `@Idempotent()` routes' key rules. It runs before the validation pipe and the
 * handler, hashing the body as the client sent it. Only a successful response is stored; when
 * the handler (or validation) fails the claim is released so the client can retry with the
 * same key.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  private readonly logger = new Logger('Idempotency');

  constructor(
    private readonly reflector: Reflector,
    private readonly idempotency: IdempotencyService,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    if (context.getType() !== 'http') return next.handle();
    const enabled = this.reflector.getAllAndOverride<boolean | undefined>(IDEMPOTENT_METADATA, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!enabled) return next.handle();

    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();
    const key = readKey(req.headers[IDEMPOTENCY_KEY_HEADER.toLowerCase()]);
    const { tenantId } = requestContextOf(req);
    if (tenantId === undefined) {
      // A programming error, not a client one: the route was marked idempotent but nothing
      // set the tenant. Fail closed with a 500 rather than store keys without a tenant.
      throw new Error(`@Idempotent route ${req.method} ${req.path} ran without a tenant`);
    }
    const ref: IdempotencyKeyRef = {
      tenantId,
      key,
      requestHash: hashIdempotentRequest(req.method, req.originalUrl, req.body),
    };

    const claim = await this.idempotency.claim(ref);
    switch (claim.outcome) {
      case 'mismatch':
        throw new ProblemException({
          status: 422,
          code: 'IDEMPOTENCY_KEY_REUSED',
          title: 'Idempotency key reused',
          detail: 'This Idempotency-Key was already used for a different request.',
        });
      case 'in_progress':
        res.setHeader('Retry-After', '1');
        throw new ProblemException({
          status: 409,
          code: 'IDEMPOTENCY_KEY_IN_PROGRESS',
          title: 'Request in progress',
          detail: 'A request with this Idempotency-Key is still being processed.',
        });
      case 'replay':
        res.status(claim.responseStatus);
        res.setHeader(IDEMPOTENT_REPLAYED_HEADER, 'true');
        return of(claim.responseBody);
      case 'claimed':
        break;
    }

    return next.handle().pipe(
      concatMap((body: unknown) => from(this.store(ref, res.statusCode, body))),
      catchError((err: unknown) =>
        from(this.releaseQuietly(ref)).pipe(concatMap(() => throwError(() => err))),
      ),
    );
  }

  /**
   * Saves the response and passes the body on. If saving fails the work is already done, so
   * the client still gets its response; the key stays claimed until its lock runs out.
   */
  private async store(ref: IdempotencyKeyRef, status: number, body: unknown): Promise<unknown> {
    const stored = body === undefined ? null : (JSON.parse(JSON.stringify(body)) as unknown);
    try {
      await this.idempotency.complete(ref, status, stored);
    } catch (err) {
      this.logger.error(
        { msg: 'could not store idempotent response', err },
        err instanceof Error ? err.stack : undefined,
      );
    }
    return body;
  }

  private async releaseQuietly(ref: IdempotencyKeyRef): Promise<void> {
    try {
      await this.idempotency.release(ref);
    } catch (err) {
      this.logger.error({ msg: 'could not release idempotency key', err });
    }
  }
}

function readKey(header: string | string[] | undefined): string {
  if (header === undefined || header === '') {
    throw new ProblemException({
      status: 400,
      code: 'IDEMPOTENCY_KEY_REQUIRED',
      title: 'Idempotency-Key required',
      detail: `This endpoint needs an ${IDEMPOTENCY_KEY_HEADER} header.`,
    });
  }
  const value = Array.isArray(header) ? undefined : header;
  if (value === undefined || !IDEMPOTENCY_KEY_PATTERN.test(value)) {
    throw new ProblemException({
      status: 400,
      code: 'IDEMPOTENCY_KEY_INVALID',
      title: 'Invalid Idempotency-Key',
      detail: `${IDEMPOTENCY_KEY_HEADER} must be 1 to 255 visible ASCII characters.`,
    });
  }
  return value;
}
