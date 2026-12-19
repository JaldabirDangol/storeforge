import { Module } from '@nestjs/common';
import { DiscountsModule } from '../discounts/index.js';
import { InventoryModule } from '../inventory/index.js';
import { SettingsModule } from '../settings/index.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';

/** Order management for staff. Placing an order is checkout's job. */
@Module({
  imports: [DiscountsModule, InventoryModule, SettingsModule],
  controllers: [OrdersController],
  providers: [OrdersService],
})
export class OrdersModule {}
