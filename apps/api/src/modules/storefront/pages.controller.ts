import { Controller, Get, Param, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  Slug,
  StoreCategoryPage,
  StoreCategoryQuery,
  StoreCollectionPage,
  StoreHome,
  StoreProduct,
  StoreSearchPage,
  StoreSearchQuery,
  StoreSearchSuggestions,
  StoreSitemap,
  StoreSuggestQuery,
} from '@storeforge/contracts';
import type { Request } from 'express';
import { Public } from '../../platform/auth/index.js';
import { CurrentStore, StoreRoute, type StoreContext } from '../../platform/tenancy/index.js';
import { ActivityService, NOBODY, type Visitor } from '../recommendations/index.js';
import { StorePagesService } from './pages.service.js';

/** Public, read-only: published data of the store the request host names. */
@ApiTags('store')
@Public()
@StoreRoute()
@Controller('store')
export class StorePagesController {
  constructor(
    private readonly pages: StorePagesService,
    private readonly activity: ActivityService,
  ) {}

  @Get('home')
  @ApiOperation({ summary: 'The sections of the storefront home page' })
  @ApiResponse({ status: 200, description: 'Home sections', standardSchema: StoreHome })
  home(@CurrentStore() store: StoreContext): Promise<StoreHome> {
    return this.pages.home(store.tenantId);
  }

  @Get('categories/:slug')
  @ApiOperation({ summary: 'A published category with its products, filtered and sorted' })
  @ApiResponse({ status: 200, description: 'Category page', standardSchema: StoreCategoryPage })
  async category(
    @CurrentStore() store: StoreContext,
    @Param('slug', { schema: Slug }) slug: string,
    @Query({ schema: StoreCategoryQuery }) query: StoreCategoryQuery,
    @Req() req: Request,
  ): Promise<StoreCategoryPage> {
    const visitor = await this.visitorFor(store, query, req);
    return this.pages.category(store.tenantId, slug, query, visitor);
  }

  @Get('collections/:slug')
  @ApiOperation({ summary: 'A published collection with its products, in their order' })
  @ApiResponse({ status: 200, description: 'Collection', standardSchema: StoreCollectionPage })
  collection(
    @CurrentStore() store: StoreContext,
    @Param('slug', { schema: Slug }) slug: string,
  ): Promise<StoreCollectionPage> {
    return this.pages.collection(store.tenantId, slug);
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

  @Get('search/suggest')
  @ApiOperation({ summary: 'What to offer while the shopper types; popular searches without q' })
  @ApiResponse({ status: 200, description: 'Suggestions', standardSchema: StoreSearchSuggestions })
  suggest(
    @CurrentStore() store: StoreContext,
    @Query({ schema: StoreSuggestQuery }) query: StoreSuggestQuery,
  ): Promise<StoreSearchSuggestions> {
    return this.pages.suggest(store.tenantId, query.q);
  }

  @Get('search')
  @ApiOperation({ summary: 'Published products matching every word of q, best matches first' })
  @ApiResponse({ status: 200, description: 'Search results', standardSchema: StoreSearchPage })
  async search(
    @CurrentStore() store: StoreContext,
    @Query({ schema: StoreSearchQuery }) query: StoreSearchQuery,
    @Req() req: Request,
  ): Promise<StoreSearchPage> {
    const visitor = await this.visitorFor(store, query, req);
    return this.pages.search(store.tenantId, query, visitor);
  }

  @Get('sitemap')
  @ApiOperation({ summary: 'Slugs of published categories and products, for sitemap.xml' })
  @ApiResponse({ status: 200, description: 'Published slugs', standardSchema: StoreSitemap })
  sitemap(@CurrentStore() store: StoreContext): Promise<StoreSitemap> {
    return this.pages.sitemap(store.tenantId);
  }

  /** Only the recommended order depends on who asks. */
  private async visitorFor(
    store: StoreContext,
    { sort }: Pick<StoreSearchQuery, 'sort'>,
    req: Request,
  ): Promise<Visitor> {
    return sort.field === 'recommended' ? this.activity.visitorOf(store.tenantId, req) : NOBODY;
  }
}
