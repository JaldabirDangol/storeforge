import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export const REQUEST_ID_HEADER = 'X-Request-Id';

/** Accept an incoming id only if it is a short, plain token, so it is safe to log and echo. */
const SAFE_REQUEST_ID = /^[A-Za-z0-9._:-]{8,64}$/;

/** Express request with the id set by {@link requestIdMiddleware}. */
type RequestWithId = Request & { requestId?: string };

export function resolveRequestId(incoming: string | string[] | undefined): string {
  const value = Array.isArray(incoming) ? incoming[0] : incoming;
  return value !== undefined && SAFE_REQUEST_ID.test(value) ? value : randomUUID();
}

/**
 * Gives every request an id and echoes it in `X-Request-Id`. Runs first, before
 * body parsing, so even a rejected body or an unknown route gets one.
 */
export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const id = resolveRequestId(req.headers['x-request-id']);
  (req as RequestWithId).requestId = id;
  res.setHeader(REQUEST_ID_HEADER, id);
  next();
}

/** The request's id, generating one if the middleware did not run. */
export function requestIdOf(req: Request): string {
  const withId = req as RequestWithId;
  withId.requestId ??= randomUUID();
  return withId.requestId;
}
