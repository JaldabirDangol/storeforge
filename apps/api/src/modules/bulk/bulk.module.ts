import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/index.js';
import { InventoryModule } from '../inventory/index.js';
import { BulkVariantsService } from './bulk-variants.service.js';
import { BulkController } from './bulk.controller.js';
import { ProductCsvService } from './product-csv.service.js';

/** CSV product import and export, and bulk price and stock changes, through the facades. */
@Module({
  imports: [CatalogModule, InventoryModule],
  controllers: [BulkController],
  providers: [BulkVariantsService, ProductCsvService],
})
export class BulkModule {}
