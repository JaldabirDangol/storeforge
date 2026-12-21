import { Module } from '@nestjs/common';
import { CatalogBulk } from './bulk-catalog.js';
import { CatalogService } from './catalog.service.js';
import { CategoriesController } from './categories.controller.js';
import { CategoriesService } from './categories.service.js';
import { CollectionsController } from './collections.controller.js';
import { CollectionsService } from './collections.service.js';
import { ImagesController } from './images.controller.js';
import { ImagesService } from './images.service.js';
import { AdminMediaController, StoreMediaController } from './media.controller.js';
import { ProductsController } from './products.controller.js';
import { ProductsService } from './products.service.js';
import { VariantsService } from './variants.service.js';

/** Categories, products, options, variants and product images. Other modules use only {@link CatalogService}. */
@Module({
  controllers: [
    CategoriesController,
    CollectionsController,
    ProductsController,
    ImagesController,
    AdminMediaController,
    StoreMediaController,
  ],
  providers: [
    CatalogBulk,
    CatalogService,
    CategoriesService,
    CollectionsService,
    ImagesService,
    ProductsService,
    VariantsService,
  ],
  exports: [CatalogBulk, CatalogService],
})
export class CatalogModule {}
