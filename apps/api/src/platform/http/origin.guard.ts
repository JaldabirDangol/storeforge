import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { APP_CONFIG, httpsOrigin, type AppConfig } from '../config/index.js';
import { ProblemException } from './problem.exception.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export interface OriginCheckInput {
  method: string;
  cookie: string | undefined;
  origin: string | undefined;
  secFetchSite: string | undefined;
  /** The one origin that may send cookie writes to the route: the dashboard's, or the store's own. */
  allowedOrigin: string;
}

/**
 * Cross-site request forgery check for our own routes (architecture sections 6
 * and Issue 3). Better Auth checks origins only on its own /auth routes.
 *
 * A state-changing request (anything but GET, HEAD, OPTIONS) that carries a
 * cookie is allowed only when:
 *  - the browser says `Sec-Fetch-Site: same-origin`, or
 *  - it sends no `Sec-Fetch-Site` (older browsers) and `Origin` equals the
 *    dashboard origin exactly.
 * A request whose `Sec-Fetch-Site` is `same-site`, `cross-site` or `none` is
 * refused even with a matching `Origin`: on a self-hosted install the shop host
 * is same-site with the admin host, and that is the case this check stops.
 * On `/api/v1/store/*` the origin compared is the store host of the request itself, not the
 * dashboard's. Requests without cookies (bearer tokens, API keys, native apps) are not
 * affected: they carry no ambient credentials.
 */
export function isOriginAllowed(input: OriginCheckInput): boolean {
  if (SAFE_METHODS.has(input.method.toUpperCase())) return true;
  if (input.cookie === undefined || input.cookie.trim() === '') return true;
  if (input.secFetchSite !== undefined) return input.secFetchSite === 'same-origin';
  return input.origin === input.allowedOrigin;
}

@Injectable()
export class OriginGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest<Request>();
    const allowed = isOriginAllowed({
      method: req.method,
      cookie: req.headers.cookie,
      origin: req.headers.origin,
      secFetchSite: single(req.headers['sec-fetch-site']),
      allowedOrigin: this.allowedOrigin(req),
    });
    if (!allowed) {
      throw new ProblemException({
        status: 403,
        code: 'ORIGIN_NOT_ALLOWED',
        title: 'Request origin not allowed',
        detail: 'State-changing requests with cookies must come from the dashboard origin.',
      });
    }
    return true;
  }

  private allowedOrigin(req: Request): string {
    if (!req.path.startsWith('/api/v1/store/')) return this.config.adminOrigin;
    return httpsOrigin((req.hostname ?? '').toLowerCase(), this.config.publicHttpsPort);
  }
}

function single(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
