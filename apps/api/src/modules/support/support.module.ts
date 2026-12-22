import { Module } from '@nestjs/common';
import { RateLimitService } from '../../platform/rate-limit/index.js';
import { CustomersModule } from '../customers/index.js';
import { AdminSupportController } from './admin-support.controller.js';
import { AdminTicketsService } from './admin-tickets.service.js';
import { SupportContentService } from './content.service.js';
import { ShopperTicketsService } from './shopper-tickets.service.js';
import { SupportErasure } from './support-erasure.js';
import { ShopperSupportController, StoreSupportController } from './store-support.controller.js';

/** Customer support: tickets, live chat by polling, product questions and the FAQ. */
@Module({
  imports: [CustomersModule],
  controllers: [StoreSupportController, ShopperSupportController, AdminSupportController],
  providers: [
    ShopperTicketsService,
    AdminTicketsService,
    SupportContentService,
    SupportErasure,
    RateLimitService,
  ],
  // Checkout removes the tickets of an erased account's orders.
  exports: [SupportErasure],
})
export class SupportModule {}
