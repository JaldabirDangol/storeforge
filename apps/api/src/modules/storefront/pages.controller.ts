import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  Slug,
  StoreCategoryPage,
  StoreCategoryQuery,
  StoreHome,
  StoreProduct,
  StoreSearchPage,
  StoreSearchQuery,
  StoreSitemap,
} from '@storeforge/contracts';
import { Public } from '../../platform/auth/index.js';
import { CurrentStore, StoreRoute, type StoreContext } from '../../platform/tenancy/index.js';
import { StorePagesService } from './pages.service.js';

/** Public, read-only: published data of the store the request host names. */
@ApiTags('store')
@Public()
@StoreRoute()
@Controller('store')
export class StorePagesController {
  constructor(private readonly pages: StorePagesService) {}

  @Get('home')
  @ApiOperation({ summary: 'The sections of the storefront home page' })
  @ApiResponse({ status: 200, description: 'Home sections', standardSchema: StoreHome })
  home(@CurrentStore() store: StoreContext): Promise<StoreHome> {
    return this.pages.home(store.tenantId);
  }

  @Get('categories/:slug')
  @ApiOperation({ summary: 'A published category with its products, filtered and sorted' })
  @ApiResponse({ status: 200, description: 'Category page', standardSchema: StoreCategoryPage })
  category(
    @CurrentStore() store: StoreContext,
    @Param('slug', { schema: Slug }) slug: string,
    @Query({ schema: StoreCategoryQuery }) query: StoreCategoryQuery,
  ): Promise<StoreCategoryPage> {
    return this.pages.category(store.tenantId, slug, query);
  }

  @Get('products/:slug')
  @ApiOperation({ summary: 'A published product with its variants, availability and related' })
  @ApiResponse({ status: 200, description: 'Product page', standardSchema: StoreProduct })
  product(
    @CurrentStore() store: StoreContext,
    @Param('slug', { schema: Slug }) slug: string,
  ): Promise<StoreProduct> {
    return this.pages.product(store.tenantId, slug);
  }

  @Get('search')
  @ApiOperation({ summary: 'Published products whose title has every word of q' })
  @ApiResponse({ status: 200, description: 'Search results', standardSchema: StoreSearchPage })
  search(
    @CurrentStore() store: StoreContext,
    @Query({ schema: StoreSearchQuery }) query: StoreSearchQuery,
  ): Promise<StoreSearchPage> {
    return this.pages.search(store.tenantId, query);
  }

  @Get('sitemap')
  @ApiOperation({ summary: 'Slugs of published categories and products, for sitemap.xml' })
  @ApiResponse({ status: 200, description: 'Published slugs', standardSchema: StoreSitemap })
  sitemap(@CurrentStore() store: StoreContext): Promise<StoreSitemap> {
    return this.pages.sitemap(store.tenantId);
  }
}
