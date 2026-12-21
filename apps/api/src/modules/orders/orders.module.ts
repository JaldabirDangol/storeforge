import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/index.js';
import { PromotionsModule } from '../promotions/index.js';
import { SettingsModule } from '../settings/index.js';
import { BlockedContactsController } from './blocked-contacts.controller.js';
import { BlockedContactsService } from './blocked-contacts.js';
import { BulkOrdersController } from './bulk-orders.controller.js';
import { OrderCancellation } from './cancellation.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';
import { SalesOverviewController } from './sales-overview.controller.js';
import { SalesOverviewService } from './sales-overview.service.js';

/** Order management for staff, and the overview's sales figures. Placing an order is checkout's job. */
@Module({
  imports: [InventoryModule, PromotionsModule, SettingsModule],
  controllers: [
    OrdersController,
    BulkOrdersController,
    BlockedContactsController,
    ReportsController,
    SalesOverviewController,
  ],
  providers: [
    OrderCancellation,
    OrdersService,
    BlockedContactsService,
    ReportsService,
    SalesOverviewService,
  ],
  exports: [OrderCancellation],
})
export class OrdersModule {}
