import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { requestContextOf } from '../http/request-context.js';
import { redactText } from './redact.js';

const logger = new Logger('HTTP');

/**
 * One log line per finished request: method, path (no query string, which can carry tokens),
 * status and duration, plus `requestId` and `tenantId`. Never headers or bodies. 5xx responses
 * are logged at `error`, 4xx at `warn`. Health probes are skipped to keep the log readable.
 */
export function accessLogMiddleware(req: Request, res: Response, next: NextFunction): void {
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    const path = req.originalUrl.split('?', 1)[0] ?? '';
    if (path.endsWith('/health/live') || path.endsWith('/health/ready')) {
      if (res.statusCode < 500) return;
    }
    const ctx = requestContextOf(req);
    const entry = {
      msg: 'request completed',
      method: req.method,
      // Some paths carry a one-time token (the reset-password link).
      path: redactText(path),
      statusCode: res.statusCode,
      durationMs: Number((process.hrtime.bigint() - started) / 1000n) / 1000,
      requestId: ctx.requestId,
      ...(ctx.tenantId !== undefined ? { tenantId: ctx.tenantId } : {}),
    };
    if (res.statusCode >= 500) logger.error(entry);
    else if (res.statusCode >= 400) logger.warn(entry);
    else logger.log(entry);
  });
  next();
}
