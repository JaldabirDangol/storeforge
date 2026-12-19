import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import type { Request } from 'express';
import { APP_CONFIG, type AppConfig } from '../config/index.js';
import { ProblemException } from '../http/problem.exception.js';
import { setRequestTenant } from '../http/request-context.js';
import { storeHostOf, withoutPort } from './store-host.js';
import { StoreTenantResolver } from './store-tenant.resolver.js';

/** The store a `/store/*` request is for, as {@link StoreTenantGuard} resolved it. */
export interface StoreContext {
  tenantId: string;
  host: string;
}

export interface StoreRequest extends Request {
  store?: StoreContext;
}

/**
 * Resolves the store for `/api/v1/store/*` routes from the request host. An unknown host, the
 * dashboard or api host, or (single mode) any host but `STORE_HOST` gets the same 404 as an
 * unknown route, so the response says nothing about which stores exist. On success the tenant
 * goes on the request (`@CurrentStore()`) and into the request context, so log lines carry it
 * and `@Idempotent()` routes store their keys under it.
 *
 * Attached with `@StoreRoute()`. It runs after the global guards; store routes are `@Public()`,
 * so the staff guard lets them through without a session.
 */
@Injectable()
export class StoreTenantGuard implements CanActivate {
  private readonly logger = new Logger('StoreTenant');

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly resolver: StoreTenantResolver,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<StoreRequest>();
    const host = storeHostOf(req, this.config);
    const tenantId = host ? await this.resolver.resolve(host) : null;
    if (!host || !tenantId) {
      if (host && this.config.deploymentMode === 'single') {
        // STORE_HOST itself is unknown: the install has no verified tenant_domain row for it.
        this.logger.warn(
          `STORE_HOST ${withoutPort(this.config.storeHost)} has no verified tenant_domain row; ` +
            'create-admin writes it (in development, bun run db:seed)',
        );
      }
      throw new ProblemException({ status: 404, code: 'NOT_FOUND', title: 'Not Found' });
    }
    req.store = { tenantId, host };
    setRequestTenant(req, tenantId);
    return true;
  }
}
