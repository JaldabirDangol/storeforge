import { Module } from '@nestjs/common';
import { RateLimitService } from '../../platform/rate-limit/index.js';
import { CartModule } from '../cart/index.js';
import { CatalogModule } from '../catalog/index.js';
import { CustomersModule } from '../customers/index.js';
import { DiscountsModule } from '../discounts/index.js';
import { InventoryModule } from '../inventory/index.js';
import { SettingsModule } from '../settings/index.js';
import { CheckoutController } from './checkout.controller.js';
import { CheckoutService } from './checkout.service.js';

/** Turns a cart into an order. It calls the modules below it; nothing calls it. */
@Module({
  imports: [
    CartModule,
    CatalogModule,
    CustomersModule,
    DiscountsModule,
    InventoryModule,
    SettingsModule,
  ],
  controllers: [CheckoutController],
  providers: [CheckoutService, RateLimitService],
})
export class CheckoutModule {}
