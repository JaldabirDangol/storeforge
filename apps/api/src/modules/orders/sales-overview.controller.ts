import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { RefundsOwed, SalesOverview } from '@storeforge/contracts';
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

  @Get('refunds-owed')
  @RequirePermission('orders:refund')
  @ApiOperation({
    summary:
      'Refunds still to send back, including payments that arrived after their order was cancelled',
  })
  @ApiResponse({ status: 200, description: 'The refunds owed', standardSchema: RefundsOwed })
  refundsOwed(@CurrentTenant() tenant: TenantContextOf) {
    return this.overview.refundsOwed(tenant);
  }
}
