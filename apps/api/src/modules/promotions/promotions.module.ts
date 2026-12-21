import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/index.js';
import { DiscountsModule } from '../discounts/index.js';
import { PricingService } from './pricing.service.js';
import { PromotionsController } from './promotions.controller.js';
import { PromotionsService } from './promotions.service.js';
import { DiscountSources } from './sources.js';

/** Automatic offers and the price evaluation. Other modules use {@link PricingService}. */
@Module({
  imports: [CatalogModule, DiscountsModule],
  controllers: [PromotionsController],
  providers: [PricingService, PromotionsService, DiscountSources],
  exports: [PricingService, DiscountSources],
})
export class PromotionsModule {}
