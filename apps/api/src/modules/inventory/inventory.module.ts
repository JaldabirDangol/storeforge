import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/index.js';
import { InventoryController } from './inventory.controller.js';
import { InventoryService } from './inventory.service.js';
import { LowStockService } from './low-stock.service.js';

/** Stock per variant and its history. Other modules use only {@link InventoryService}. */
@Module({
  imports: [CatalogModule],
  controllers: [InventoryController],
  providers: [InventoryService, LowStockService],
  exports: [InventoryService],
})
export class InventoryModule {}
