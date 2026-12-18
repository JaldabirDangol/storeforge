import { AsyncLocalStorage } from 'node:async_hooks';
import type { NextFunction, Request, Response } from 'express';
import { requestIdOf } from './request-id.js';

/** Per-request facts that log lines and request-scoped platform code need. */
export interface RequestContext {
  readonly requestId: string;
  /** Set by the tenancy layer once it has resolved and checked the tenant. */
  tenantId?: string;
  /** The acting staff user, when there is one. */
  userId?: string;
}

const storage = new AsyncLocalStorage<RequestContext>();
const CONTEXT = Symbol('storeforge.requestContext');
type RequestWithContext = Request & { [CONTEXT]?: RequestContext };

/** The context of `req`, created on first use. */
export function requestContextOf(req: Request): RequestContext {
  const withContext = req as RequestWithContext;
  withContext[CONTEXT] ??= { requestId: requestIdOf(req) };
  return withContext[CONTEXT];
}

/** The context of the request being handled, or undefined outside a request (startup, jobs). */
export function currentRequestContext(): RequestContext | undefined {
  return storage.getStore();
}

/**
 * Records the request's tenant (and acting user). Called by the tenancy layer after it has
 * checked membership or the store host; idempotency keys and log lines use it.
 */
export function setRequestTenant(req: Request, tenantId: string, userId?: string): void {
  const ctx = requestContextOf(req);
  ctx.tenantId = tenantId;
  if (userId !== undefined) ctx.userId = userId;
}

/**
 * Runs the rest of the request inside its {@link RequestContext}, so log lines written anywhere
 * below carry its `requestId` and `tenantId`. Mounted after the body parser: the parser resumes
 * from stream events, which would drop a context entered before it.
 */
export function requestContextMiddleware(req: Request, _res: Response, next: NextFunction): void {
  storage.run(requestContextOf(req), next);
}
