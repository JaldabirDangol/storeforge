import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { STORE_ID_HEADER } from '@storeforge/contracts';
import type { Request } from 'express';
import { APP_CONFIG, type AppConfig } from '../config/index.js';
import { hostAudience } from '../http/host-audience.guard.js';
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const notFound = () => new ProblemException({ status: 404, code: 'NOT_FOUND', title: 'Not Found' });

/**
 * Resolves the store for `/api/v1/store/*` routes from the request host. An unknown host, the
 * dashboard or api host, or (single mode) any host but `STORE_HOST` gets the same 404 as an
 * unknown route, so the response says nothing about which stores exist. On success the tenant
 * goes on the request (`@CurrentStore()`) and into the request context, so log lines carry it
 * and `@Idempotent()` routes store their keys under it.
 *
 * On the api host (native apps; Caddy strips cookies there) the store comes from the
 * `X-Store-Id` header instead: a UUID naming a store with a verified `tenant_domain` row, and in
 * single mode the store of `STORE_HOST`. Anything else is the same 404. `host` is then that
 * store's verified host (single mode: `STORE_HOST`), so links built from it (the payment return
 * address, the order status link) still point at the store, never at the api host.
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
    if (hostAudience(req.hostname, this.config) === 'api') {
      const store = await this.byStoreId(req.headers[STORE_ID_HEADER.toLowerCase()]);
      if (!store) throw notFound();
      req.store = store;
      setRequestTenant(req, store.tenantId);
      return true;
    }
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
      throw notFound();
    }
    req.store = { tenantId, host };
    setRequestTenant(req, tenantId);
    return true;
  }

  /** The store an api-host request names in `X-Store-Id`, or null when it names none of ours. */
  private async byStoreId(raw: string | string[] | undefined): Promise<StoreContext | null> {
    if (typeof raw !== 'string' || !UUID.test(raw)) return null;
    const tenantId = raw.toLowerCase();
    if (this.config.deploymentMode === 'single') {
      const host = withoutPort(this.config.storeHost);
      return (await this.resolver.resolve(host)) === tenantId ? { tenantId, host } : null;
    }
    const host = await this.resolver.hostOf(tenantId);
    return host ? { tenantId, host } : null;
  }
}
