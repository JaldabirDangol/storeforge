import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { RecommendationPerformance, RecommendationPerformanceQuery } from '@storeforge/contracts';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { RecommendationPerformanceService } from './performance.service.js';

@ApiTags('recommendations')
@Controller('admin/recommendations')
export class RecommendationPerformanceController {
  constructor(private readonly performance: RecommendationPerformanceService) {}

  @Get('performance')
  @RequirePermission('orders:read')
  @ApiOperation({ summary: 'What recommendations were shown, opened and led to' })
  @ApiResponse({ status: 200, description: 'Figures', standardSchema: RecommendationPerformance })
  overview(
    @CurrentTenant() tenant: TenantContextOf,
    @Query({ schema: RecommendationPerformanceQuery }) { days }: RecommendationPerformanceQuery,
  ): Promise<RecommendationPerformance> {
    return this.performance.overview(tenant, days);
  }
}
