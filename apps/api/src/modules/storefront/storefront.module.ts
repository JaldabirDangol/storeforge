import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/index.js';
import { ContentModule } from '../content/index.js';
import { InventoryModule } from '../inventory/index.js';
import { PromotionsModule } from '../promotions/index.js';
import { RateLimitService } from '../../platform/rate-limit/index.js';
import { RecommendationsModule } from '../recommendations/index.js';
import { ReviewsModule } from '../reviews/index.js';
import { SearchModule } from '../search/index.js';
import { SettingsModule } from '../settings/index.js';
import { StorePagesController } from './pages.controller.js';
import { StorePagesService } from './pages.service.js';
import { StoreRecommendationsController } from './recommendations.controller.js';
import { StorefrontController } from './storefront.controller.js';
import { StorefrontService } from './storefront.service.js';

@Module({
  imports: [
    CatalogModule,
    ContentModule,
    InventoryModule,
    PromotionsModule,
    RecommendationsModule,
    ReviewsModule,
    SearchModule,
    SettingsModule,
  ],
  controllers: [StorefrontController, StorePagesController, StoreRecommendationsController],
  providers: [RateLimitService, StorefrontService, StorePagesService],
  exports: [StorefrontService],
})
export class StorefrontModule {}
