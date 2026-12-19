import { Global, Module } from '@nestjs/common';
import { StoreTenantGuard } from './store-tenant.guard.js';
import { TlsAskController } from './tls-ask.controller.js';
import { STORE_HOST_CLOCK, StoreTenantResolver } from './store-tenant.resolver.js';

/** Store host resolution for `/api/v1/store/*` routes (docs/architecture/multi-tenancy.md). */
@Global()
@Module({
  controllers: [TlsAskController],
  providers: [
    { provide: STORE_HOST_CLOCK, useValue: () => Date.now() },
    StoreTenantResolver,
    StoreTenantGuard,
  ],
  exports: [StoreTenantResolver, StoreTenantGuard],
})
export class TenancyModule {}
