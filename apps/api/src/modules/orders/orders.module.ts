import { Module } from '@nestjs/common';
import { DiscountsModule } from '../discounts/index.js';
import { InventoryModule } from '../inventory/index.js';
import { SettingsModule } from '../settings/index.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';
import { SalesOverviewController } from './sales-overview.controller.js';
import { SalesOverviewService } from './sales-overview.service.js';

/** Order management for staff, and the overview's sales figures. Placing an order is checkout's job. */
@Module({
  imports: [DiscountsModule, InventoryModule, SettingsModule],
  controllers: [OrdersController, SalesOverviewController],
  providers: [OrdersService, SalesOverviewService],
})
export class OrdersModule {}
