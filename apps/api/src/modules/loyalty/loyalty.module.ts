import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/index.js';
import { AdminLoyaltyController, ShopperLoyaltyController } from './loyalty.controller.js';
import { LoyaltyService } from './loyalty.service.js';

/** Loyalty points and referrals. Checkout and orders use its functions, not its services. */
@Module({
  imports: [CustomersModule],
  controllers: [AdminLoyaltyController, ShopperLoyaltyController],
  providers: [LoyaltyService],
})
export class LoyaltyModule {}
