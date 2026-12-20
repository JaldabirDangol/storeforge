import { Module } from '@nestjs/common';
import { RateLimitService } from '../../platform/rate-limit/index.js';
import { CatalogModule } from '../catalog/index.js';
import { CustomersModule } from '../customers/index.js';
import { InventoryModule } from '../inventory/index.js';
import { SettingsModule } from '../settings/index.js';
import { ActivityController } from './activity.controller.js';
import { ActivityService } from './activity.service.js';
import { RecommendationPerformanceController } from './performance.controller.js';
import { RecommendationPerformanceService } from './performance.service.js';
import { RecommendationsService } from './recommendations.service.js';
import { StoreIndexes } from './store-index.js';

/**
 * Keeps shoppers' activity and picks products from it (docs/architecture/recommendations.md).
 * It returns product ids; the storefront module shows them.
 */
@Module({
  imports: [CatalogModule, CustomersModule, InventoryModule, SettingsModule],
  controllers: [ActivityController, RecommendationPerformanceController],
  providers: [
    ActivityService,
    RateLimitService,
    RecommendationPerformanceService,
    RecommendationsService,
    StoreIndexes,
  ],
  exports: [ActivityService, RecommendationsService],
})
export class RecommendationsModule {}
