import { Body, Controller, Get, Headers, Param, Put, Res } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  AdminStorePage,
  AdminStorePageList,
  PublicStorePage,
  StorePageSlug,
  StorePageUpdate,
} from '@storeforge/contracts';
import type { Response } from 'express';
import {
  CurrentTenant,
  Public,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { CurrentStore, StoreRoute, type StoreContext } from '../../platform/tenancy/index.js';
import { ContentService, type Versioned } from './content.service.js';

const ETagHeader = { ETag: { description: 'Version of the page', schema: { type: 'string' } } };

function tagged(res: Response, result: Versioned): AdminStorePage {
  res.setHeader('ETag', `"${result.version}"`);
  return result.body;
}

@ApiTags('pages')
@Controller('admin/pages')
export class PagesAdminController {
  constructor(private readonly content: ContentService) {}

  @Get()
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'The text pages: saved, or the starting template' })
  @ApiResponse({ status: 200, description: 'All pages', standardSchema: AdminStorePageList })
  async list(@CurrentTenant() tenant: TenantContextOf): Promise<AdminStorePageList> {
    return { items: await this.content.list(tenant) };
  }

  @Get(':slug')
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'One text page' })
  @ApiResponse({
    status: 200,
    description: 'The page; a never-saved one has ETag "0"',
    standardSchema: AdminStorePage,
    headers: ETagHeader,
  })
  async get(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('slug', { schema: StorePageSlug }) slug: StorePageSlug,
    @Res({ passthrough: true }) res: Response,
  ) {
    return tagged(res, await this.content.get(tenant, slug));
  }

  @Put(':slug')
  @RequirePermission('settings:manage')
  @ApiHeader({ name: 'If-Match', required: false, description: 'The ETag you last saw' })
  @ApiOperation({ summary: 'Save a text page and choose whether shoppers see it' })
  @ApiResponse({
    status: 200,
    description: 'Saved',
    standardSchema: AdminStorePage,
    headers: ETagHeader,
  })
  async save(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('slug', { schema: StorePageSlug }) slug: StorePageSlug,
    @Body({ schema: StorePageUpdate }) body: StorePageUpdate,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return tagged(res, await this.content.save(tenant, slug, body, ifMatch));
  }
}

@ApiTags('store')
@Public()
@StoreRoute()
@Controller('store/pages')
export class StoreContentController {
  constructor(private readonly content: ContentService) {}

  @Get(':slug')
  @ApiOperation({ summary: 'A published text page' })
  @ApiResponse({ status: 200, description: 'The page', standardSchema: PublicStorePage })
  page(
    @CurrentStore() store: StoreContext,
    @Param('slug', { schema: StorePageSlug }) slug: StorePageSlug,
  ): Promise<PublicStorePage> {
    return this.content.publicPage(store.tenantId, slug);
  }
}
