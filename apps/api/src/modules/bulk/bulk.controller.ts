import { Body, Controller, Get, HttpCode, Post, Query, Res } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  BulkPriceResult,
  BulkPriceUpdate,
  BulkStockResult,
  BulkStockUpdate,
  BulkVariantPage,
  BulkVariantQuery,
  ProductImportRequest,
  ProductImportResult,
} from '@storeforge/contracts';
import type { Response } from 'express';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { sendCsv } from '../../platform/http/index.js';
import { BulkVariantsService } from './bulk-variants.service.js';
import { ProductCsvService } from './product-csv.service.js';

@ApiTags('bulk')
@Controller('admin/bulk')
export class BulkController {
  constructor(
    private readonly csv: ProductCsvService,
    private readonly variants: BulkVariantsService,
  ) {}

  @Get('products/export')
  @RequirePermission('products:read')
  @ApiOperation({ summary: 'Every product that is not archived, as CSV, one row per variant' })
  @ApiOkResponse({
    description: 'The CSV file',
    content: { 'text/csv': { schema: { type: 'string' } } },
  })
  @ApiConflictResponse({ description: 'EXPORT_TOO_LARGE' })
  async export(@CurrentTenant() tenant: TenantContextOf, @Res() res: Response): Promise<void> {
    sendCsv(res, 'products.csv', await this.csv.export(tenant));
  }

  @Post('products/import')
  @HttpCode(200)
  @RequirePermission('products:write', 'inventory:adjust')
  @ApiOperation({ summary: 'Checks or imports a product CSV; all rows or none' })
  @ApiResponse({
    status: 200,
    description: 'What was (or would be) done, and every row that is wrong',
    standardSchema: ProductImportResult,
  })
  import(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: ProductImportRequest }) body: ProductImportRequest,
  ) {
    return this.csv.import(tenant, body);
  }

  @Get('variants')
  @RequirePermission('products:read')
  @ApiOperation({ summary: 'Variants with price, cost and stock, for bulk editing' })
  @ApiResponse({ status: 200, description: 'A page of variants', standardSchema: BulkVariantPage })
  list(
    @CurrentTenant() tenant: TenantContextOf,
    @Query({ schema: BulkVariantQuery }) query: BulkVariantQuery,
  ) {
    return this.variants.list(tenant, query);
  }

  @Post('prices')
  @HttpCode(200)
  @RequirePermission('products:write')
  @ApiOperation({ summary: 'Changes the prices of many variants, all or none' })
  @ApiResponse({ status: 200, description: 'How many changed', standardSchema: BulkPriceResult })
  @ApiNotFoundResponse({ description: 'A variant is not in this store' })
  prices(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: BulkPriceUpdate }) body: BulkPriceUpdate,
  ) {
    return this.variants.prices(tenant, body);
  }

  @Post('stock')
  @HttpCode(200)
  @RequirePermission('inventory:adjust')
  @ApiOperation({ summary: 'Changes the stock of many variants through the ledger, all or none' })
  @ApiResponse({ status: 200, description: 'How many changed', standardSchema: BulkStockResult })
  @ApiNotFoundResponse({ description: 'A variant is not in this store' })
  @ApiConflictResponse({ description: 'INSUFFICIENT_STOCK' })
  stock(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: BulkStockUpdate }) body: BulkStockUpdate,
  ) {
    return this.variants.stock(tenant, body);
  }
}
