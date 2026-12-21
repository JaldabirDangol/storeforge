import { Module } from '@nestjs/common';
import { RateLimitService } from '../../platform/rate-limit/index.js';
import { CustomersModule } from '../customers/index.js';
import { InventoryModule } from '../inventory/index.js';
import { AdminReturnsController } from './admin-returns.controller.js';
import { AdminReturnsService } from './admin-returns.service.js';
import { ReturnErasure } from './return-erasure.js';
import { ShopperReturnsService } from './returns.service.js';
import { AccountReturnsController, GuestReturnsController } from './shopper-returns.controller.js';

/** Returns of delivered items. Checkout uses it for order links and account deletion. */
@Module({
  imports: [CustomersModule, InventoryModule],
  controllers: [AccountReturnsController, GuestReturnsController, AdminReturnsController],
  providers: [ShopperReturnsService, AdminReturnsService, ReturnErasure, RateLimitService],
  exports: [ReturnErasure],
})
export class ReturnsModule {}
