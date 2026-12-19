import { Module } from '@nestjs/common';
import { CatalogService } from './catalog.service.js';
import { CategoriesController } from './categories.controller.js';
import { CategoriesService } from './categories.service.js';
import { ProductsController } from './products.controller.js';
import { ProductsService } from './products.service.js';
import { VariantsService } from './variants.service.js';

/** Categories, products, options and variants. Other modules use only {@link CatalogService}. */
@Module({
  controllers: [CategoriesController, ProductsController],
  providers: [CatalogService, CategoriesService, ProductsService, VariantsService],
  exports: [CatalogService],
})
export class CatalogModule {}
