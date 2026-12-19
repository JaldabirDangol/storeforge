import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/index.js';
import { InventoryController } from './inventory.controller.js';
import { InventoryService } from './inventory.service.js';

/** Stock per variant and its history. Other modules use only {@link InventoryService}. */
@Module({
  imports: [CatalogModule],
  controllers: [InventoryController],
  providers: [InventoryService],
  exports: [InventoryService],
})
export class InventoryModule {}
