import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { APP_CONFIG, httpsOrigin, type AppConfig } from '../config/index.js';
import { ProblemException } from './problem.exception.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Set by `@StoreRoute()`: the route belongs to a store host, not to the dashboard. */
export const STORE_ROUTE = 'storeforge:store-route';

export interface OriginCheckInput {
  method: string;
  cookie: string | undefined;
  origin: string | undefined;
  secFetchSite: string | undefined;
  /** The one origin allowed: the dashboard's, or on a store route the store's own. */
  allowedOrigin: string;
  storeRoute?: boolean;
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
 * Requests without cookies (bearer tokens, API keys, native apps) are not
 * affected: they carry no ambient credentials.
 *
 * On store routes the origin that counts is the store's own (`https://<request
 * host>`), and a request without a cookie that names another origin is refused
 * too: the first add to cart has no cookie yet, and another site must not be able
 * to replace a shopper's cart with one of its own.
 */
export function isOriginAllowed(input: OriginCheckInput): boolean {
  if (SAFE_METHODS.has(input.method.toUpperCase())) return true;
  if (input.cookie === undefined || input.cookie.trim() === '') {
    if (!input.storeRoute) return true;
    if (input.secFetchSite !== undefined) return input.secFetchSite === 'same-origin';
    return input.origin === undefined || input.origin === input.allowedOrigin;
  }
  if (input.secFetchSite !== undefined) return input.secFetchSite === 'same-origin';
  return input.origin === input.allowedOrigin;
}

@Injectable()
export class OriginGuard implements CanActivate {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest<Request>();
    const storeRoute =
      this.reflector.getAllAndOverride<boolean>(STORE_ROUTE, [
        context.getHandler(),
        context.getClass(),
      ]) === true;
    const allowed = isOriginAllowed({
      method: req.method,
      cookie: req.headers.cookie,
      origin: req.headers.origin,
      secFetchSite: single(req.headers['sec-fetch-site']),
      allowedOrigin: storeRoute
        ? httpsOrigin(req.hostname ?? '', this.config.publicHttpsPort)
        : this.config.adminOrigin,
      storeRoute,
    });
    if (!allowed) {
      throw new ProblemException({
        status: 403,
        code: 'ORIGIN_NOT_ALLOWED',
        title: 'Request origin not allowed',
        detail: storeRoute
          ? 'State-changing requests must come from the store’s own pages.'
          : 'State-changing requests with cookies must come from the dashboard origin.',
      });
    }
    return true;
  }
}

function single(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
