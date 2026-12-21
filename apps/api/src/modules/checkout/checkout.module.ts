import { Module } from '@nestjs/common';
import { RateLimitService } from '../../platform/rate-limit/index.js';
import { CartModule } from '../cart/index.js';
import { CatalogModule } from '../catalog/index.js';
import { CustomersModule } from '../customers/index.js';
import { InventoryModule } from '../inventory/index.js';
import { OrdersModule } from '../orders/index.js';
import { PaymentsModule } from '../payments/index.js';
import { PromotionsModule } from '../promotions/index.js';
import { ReturnsModule } from '../returns/index.js';
import { RecommendationsModule } from '../recommendations/index.js';
import { SettingsModule } from '../settings/index.js';
import { CheckoutController } from './checkout.controller.js';
import { CheckoutService } from './checkout.service.js';
import { OrderClaims } from './order-claims.js';
import { OrderErasure } from './order-erasure.js';
import { SupportModule } from '../support/index.js';
import { ShopperOrdersController } from './shopper-orders.controller.js';

/**
 * Turns a cart into an order. It calls the modules below it; nothing calls it. It also shows
 * shoppers their orders and claims guest orders at sign-in (task 22).
 */
@Module({
  imports: [
    SupportModule,
    CartModule,
    CatalogModule,
    CustomersModule,
    InventoryModule,
    OrdersModule,
    PaymentsModule,
    PromotionsModule,
    RecommendationsModule,
    ReturnsModule,
    SettingsModule,
  ],
  controllers: [CheckoutController, ShopperOrdersController],
  providers: [CheckoutService, OrderClaims, OrderErasure, RateLimitService],
})
export class CheckoutModule {}
