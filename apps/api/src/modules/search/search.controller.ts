import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  SearchReport,
  SearchReportQuery,
  Synonym,
  SynonymInput,
  SynonymList,
} from '@storeforge/contracts';
import { z } from 'zod';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { SearchService } from './search.service.js';

@ApiTags('search')
@Controller('admin/search')
export class SearchAdminController {
  constructor(private readonly search: SearchService) {}

  @Get('report')
  @RequirePermission('products:read')
  @ApiOperation({ summary: 'Frequent searches and searches that found nothing' })
  @ApiResponse({ status: 200, description: 'The report', standardSchema: SearchReport })
  report(
    @CurrentTenant() tenant: TenantContextOf,
    @Query({ schema: SearchReportQuery }) query: SearchReportQuery,
  ): Promise<SearchReport> {
    return this.search.report(tenant, query.days);
  }

  @Get('synonyms')
  @RequirePermission('products:read')
  @ApiOperation({ summary: 'Groups of words that search treats as the same' })
  @ApiResponse({ status: 200, description: 'All groups', standardSchema: SynonymList })
  async list(@CurrentTenant() tenant: TenantContextOf): Promise<SynonymList> {
    return { items: await this.search.synonyms(tenant) };
  }

  @Post('synonyms')
  @RequirePermission('products:write')
  @ApiOperation({ summary: 'Add a group of words that mean the same' })
  @ApiResponse({ status: 201, description: 'Added', standardSchema: Synonym })
  add(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: SynonymInput }) body: SynonymInput,
  ): Promise<Synonym> {
    return this.search.addSynonym(tenant, body);
  }

  @Delete('synonyms/:id')
  @HttpCode(204)
  @RequirePermission('products:write')
  @ApiOperation({ summary: 'Remove a group' })
  @ApiResponse({ status: 204, description: 'Removed' })
  async remove(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: z.uuid() }) id: string,
  ): Promise<void> {
    await this.search.removeSynonym(tenant, id);
  }
}
