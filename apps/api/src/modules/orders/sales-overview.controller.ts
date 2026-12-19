import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SalesOverview } from '@storeforge/contracts';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { SalesOverviewService } from './sales-overview.service.js';

@ApiTags('orders')
@Controller('admin/overview')
export class SalesOverviewController {
  constructor(private readonly overview: SalesOverviewService) {}

  @Get('sales')
  @RequirePermission('orders:read')
  @ApiOperation({
    summary: 'Revenue, orders and average order for the last 30 days, and cash still to collect',
  })
  @ApiResponse({ status: 200, description: 'The key figures', standardSchema: SalesOverview })
  sales(@CurrentTenant() tenant: TenantContextOf) {
    return this.overview.overview(tenant);
  }
}
