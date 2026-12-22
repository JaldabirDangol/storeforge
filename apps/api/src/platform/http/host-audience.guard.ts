import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { normalizeStoreHost } from '@storeforge/db';
import type { Request } from 'express';
import { APP_CONFIG, type AppConfig } from '../config/index.js';
import { withoutPort } from '../tenancy/store-host.js';
import { ProblemException } from './problem.exception.js';

export type HostAudience = 'dashboard' | 'api' | 'other';

export function hostAudience(
  hostname: string | undefined,
  config: Pick<AppConfig, 'adminHost' | 'apiHost'>,
): HostAudience {
  const host = normalizeStoreHost(hostname ?? '');
  if (host && host === withoutPort(config.adminHost)) return 'dashboard';
  if (host && config.apiHost && host === withoutPort(config.apiHost)) return 'api';
  return 'other';
}

/**
 * The api's own copy of Caddy's host routing (architecture Issue 3, SEC-AUTHZ-05), so a proxy
 * mistake does not expose the dashboard api on a store host:
 *
 * - `admin/*` controllers answer only on the dashboard host, and on the api host (bearer tokens).
 * - `store/*` controllers never answer on the dashboard host. They answer on store hosts and on
 *   the api host (native apps, which name the store in `X-Store-Id`); which host or id is a store
 *   is StoreTenantGuard's decision.
 * - Health and the internal TLS question answer on any host.
 *
 * The host is `req.hostname`, which honours X-Forwarded-Host only from a private-network peer.
 * Better Auth's routes are not controllers; `dashboardHostOnly` covers them.
 */
@Injectable()
export class HostAudienceGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const path = String(Reflect.getMetadata(PATH_METADATA, context.getClass()) ?? '');
    const area = path.split('/').find(Boolean);
    if (area !== 'admin' && area !== 'store') return true;
    const audience = hostAudience(
      context.switchToHttp().getRequest<Request>().hostname,
      this.config,
    );
    const allowed = area === 'admin' ? audience !== 'other' : audience !== 'dashboard';
    if (!allowed) {
      // The same answer as an unknown route.
      throw new ProblemException({ status: 404, code: 'NOT_FOUND', title: 'Not Found' });
    }
    return true;
  }
}
