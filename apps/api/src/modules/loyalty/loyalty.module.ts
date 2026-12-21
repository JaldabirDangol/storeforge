import { Module, type OnModuleInit } from '@nestjs/common';
import { CustomersModule } from '../customers/index.js';
import { DiscountSources, PromotionsModule } from '../promotions/index.js';
import { pointsSource } from './checkout.js';
import { AdminLoyaltyController, ShopperLoyaltyController } from './loyalty.controller.js';
import { LoyaltyService } from './loyalty.service.js';

/**
 * Loyalty points and referrals. Points are a discount source of the price evaluation; checkout
 * and orders call the module's functions, not its services.
 */
@Module({
  imports: [CustomersModule, PromotionsModule],
  controllers: [AdminLoyaltyController, ShopperLoyaltyController],
  providers: [LoyaltyService],
})
export class LoyaltyModule implements OnModuleInit {
  constructor(private readonly sources: DiscountSources) {}

  onModuleInit(): void {
    this.sources.register(pointsSource);
  }
}
