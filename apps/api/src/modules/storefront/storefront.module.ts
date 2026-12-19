import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/index.js';
import { InventoryModule } from '../inventory/index.js';
import { ReviewsModule } from '../reviews/index.js';
import { SettingsModule } from '../settings/index.js';
import { StorePagesController } from './pages.controller.js';
import { StorePagesService } from './pages.service.js';
import { StorefrontController } from './storefront.controller.js';
import { StorefrontService } from './storefront.service.js';

@Module({
  imports: [CatalogModule, InventoryModule, ReviewsModule, SettingsModule],
  controllers: [StorefrontController, StorePagesController],
  providers: [StorefrontService, StorePagesService],
  exports: [StorefrontService],
})
export class StorefrontModule {}
