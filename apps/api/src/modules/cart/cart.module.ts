import { Module } from '@nestjs/common';
import { RateLimitService } from '../../platform/rate-limit/index.js';
import { CatalogModule } from '../catalog/index.js';
import { InventoryModule } from '../inventory/index.js';
import { PromotionsModule } from '../promotions/index.js';
import { CartController } from './cart.controller.js';
import { CartService } from './cart.service.js';

/** Guest carts on store hosts. Other modules (checkout) use only {@link CartService}. */
@Module({
  imports: [CatalogModule, InventoryModule, PromotionsModule],
  controllers: [CartController],
  providers: [CartService, RateLimitService],
  exports: [CartService],
})
export class CartModule {}
