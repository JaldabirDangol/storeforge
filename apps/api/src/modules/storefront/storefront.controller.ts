import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Storefront } from '@storeforge/contracts';
import { Public } from '../../platform/auth/index.js';
import { CurrentStore, StoreRoute, type StoreContext } from '../../platform/tenancy/index.js';
import { StorefrontService } from './storefront.service.js';

@ApiTags('store')
@Public()
@StoreRoute()
@Controller('store/storefront')
export class StorefrontController {
  constructor(private readonly storefront: StorefrontService) {}

  @Get()
  @ApiOperation({
    summary: 'The store shell for the request host: name, branding and footer details',
  })
  @ApiResponse({ status: 200, description: 'The store of this host', standardSchema: Storefront })
  get(@CurrentStore() store: StoreContext): Promise<Storefront> {
    return this.storefront.get(store.tenantId);
  }
}
