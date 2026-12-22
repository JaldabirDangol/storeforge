import {
  type ExecutionContext,
  SetMetadata,
  UseGuards,
  applyDecorators,
  createParamDecorator,
} from '@nestjs/common';
import { ApiHeader, ApiNotFoundResponse } from '@nestjs/swagger';
import { STORE_ID_HEADER } from '@storeforge/contracts';
import { STORE_ROUTE } from '../http/origin.guard.js';
import { StoreTenantGuard, type StoreContext, type StoreRequest } from './store-tenant.guard.js';

/**
 * A storefront route: the store comes from the request host (`tenant_domain`), or on the api host
 * from the `X-Store-Id` header. Unknown hosts and ids get 404. Combine with `@Public()` for routes
 * a guest may call.
 */
export const StoreRoute = () =>
  applyDecorators(
    SetMetadata(STORE_ROUTE, true),
    UseGuards(StoreTenantGuard),
    ApiHeader({
      name: STORE_ID_HEADER,
      required: false,
      description:
        'Api host only (native apps): the id of the store. Ignored on a store host, which names its store',
      schema: { type: 'string', format: 'uuid' },
    }),
    ApiNotFoundResponse({ description: 'The host is not a store of this install' }),
  );

/** The store resolved by `@StoreRoute()`. Feed `tenantId` to TenantDb.run. */
export const CurrentStore = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): StoreContext => {
    const store = ctx.switchToHttp().getRequest<StoreRequest>().store;
    if (!store) throw new Error('CurrentStore used on a route without @StoreRoute()');
    return store;
  },
);
