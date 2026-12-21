import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import { PROBLEM_CONTENT_TYPE, type ProblemDetails } from '@storeforge/contracts';
import type { Request, Response } from 'express';
import { STATUS_CODES } from 'node:http';
import { redactText } from '../logging/redact.js';
import { captureError } from '../monitoring/index.js';
import { ProblemException } from './problem.exception.js';
import { requestContextOf } from './request-context.js';
import { requestIdOf } from './request-id.js';

const CODE_BY_STATUS: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED',
  406: 'NOT_ACCEPTABLE',
  409: 'CONFLICT',
  410: 'GONE',
  412: 'PRECONDITION_FAILED',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  422: 'UNPROCESSABLE_CONTENT',
  428: 'PRECONDITION_REQUIRED',
  429: 'RATE_LIMITED',
  500: 'INTERNAL_ERROR',
  501: 'NOT_IMPLEMENTED',
  502: 'BAD_GATEWAY',
  503: 'SERVICE_UNAVAILABLE',
  504: 'GATEWAY_TIMEOUT',
};

function codeFor(status: number): string {
  return CODE_BY_STATUS[status] ?? `HTTP_${status}`;
}

function titleFor(status: number): string {
  return STATUS_CODES[status] ?? 'Error';
}

/**
 * Errors from Express middleware such as the body parser follow the
 * `http-errors` convention: a 4xx `status` and `expose: true`. Their status is
 * safe to pass on; their message is not used.
 */
function exposedClientStatus(err: unknown): number | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const { status, expose } = err as { status?: unknown; expose?: unknown };
  return expose === true && typeof status === 'number' && status >= 400 && status < 500
    ? status
    : undefined;
}

/**
 * Turns every error into `application/problem+json` (RFC 9457). Stack traces,
 * SQL and messages of unexpected errors stay in the server log, tied to the
 * response by `requestId`.
 */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const requestId = requestIdOf(req);
    const body = this.toProblem(exception, requestId);

    if (body.status >= 500) {
      const err = exception instanceof Error ? exception : new Error(String(exception));
      this.logger.error(
        `${req.method} ${redactText(req.originalUrl)} -> ${body.status} requestId=${requestId}: ${err.message}`,
        err.stack,
      );
      // Deliberate 5xx answers (a readiness probe's 503) are not errors to investigate.
      if (body.status === 500 || !(exception instanceof HttpException)) {
        if (!(exception instanceof ProblemException)) {
          captureError(exception, {
            tags: { requestId, method: req.method, tenantId: requestContextOf(req).tenantId },
            transaction: (req.route as { path?: string } | undefined)?.path ?? req.originalUrl,
          });
        }
      }
    }

    if (res.headersSent) {
      res.end();
      return;
    }
    res
      .status(body.status)
      .type(PROBLEM_CONTENT_TYPE)
      .setHeader('Cache-Control', 'no-store')
      .send(JSON.stringify(body));
  }

  private toProblem(exception: unknown, requestId: string): ProblemDetails {
    if (exception instanceof ProblemException) {
      const p = exception.problem;
      return {
        type: p.type ?? 'about:blank',
        title: p.title ?? titleFor(p.status),
        status: p.status,
        code: p.code,
        ...(p.detail !== undefined ? { detail: p.detail } : {}),
        ...(p.errors !== undefined ? { errors: p.errors } : {}),
        requestId,
      };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const detail = this.clientDetail(exception, status);
      return {
        type: 'about:blank',
        title: titleFor(status),
        status,
        code: codeFor(status),
        ...detail,
        requestId,
      };
    }

    const clientStatus = exposedClientStatus(exception);
    if (clientStatus !== undefined) {
      return {
        type: 'about:blank',
        title: titleFor(clientStatus),
        status: clientStatus,
        code: codeFor(clientStatus),
        requestId,
      };
    }

    return {
      type: 'about:blank',
      title: titleFor(500),
      status: 500,
      code: codeFor(500),
      requestId,
    };
  }

  /**
   * Nest's own 4xx messages ("Cannot GET /x", "Forbidden resource") are written
   * for clients. A message copied from a lower-level error (Nest wraps body
   * parser errors and keeps them as `cause`) can quote the input, so it is
   * replaced. 5xx messages may carry internals and are never sent.
   */
  private clientDetail(exception: HttpException, status: number): { detail?: string } {
    if (status >= 500) return {};
    if (exception.cause instanceof SyntaxError) {
      return { detail: 'The request body is not valid JSON.' };
    }
    if (exception.cause !== undefined) return {};
    const message = exception.message;
    return message && message !== titleFor(status) ? { detail: message } : {};
  }
}
