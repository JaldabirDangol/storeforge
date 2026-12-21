import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  LowStockList,
  LowStockQuery,
  StockAdjust,
  StockAlertSettings,
  StockAdjustResult,
  StockItem,
  StockListQuery,
  StockMovementListQuery,
  StockMovementPage,
  StockPage,
} from '@storeforge/contracts';
import { z } from 'zod';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { InventoryService } from './inventory.service.js';
import { LowStockService } from './low-stock.service.js';

const Id = z.uuid();

/** Reads and writes need `inventory:adjust`: staff may see and change stock but not the catalog. */
@ApiTags('inventory')
@Controller('admin/inventory')
export class InventoryController {
  constructor(
    private readonly inventory: InventoryService,
    private readonly lowStock: LowStockService,
  ) {}

  @Get('low-stock')
  @RequirePermission('inventory:adjust')
  @ApiOperation({ summary: 'Variants of published products that are low on stock' })
  @ApiResponse({ status: 200, description: 'Emptiest first', standardSchema: LowStockList })
  low(
    @CurrentTenant() tenant: TenantContextOf,
    @Query({ schema: LowStockQuery }) query: LowStockQuery,
  ) {
    return this.lowStock.list(tenant, query.limit);
  }

  @Get('alert-settings')
  @RequirePermission('inventory:adjust')
  @ApiOperation({ summary: 'When stock counts as low, and whether the store is mailed' })
  @ApiResponse({ status: 200, description: 'The settings', standardSchema: StockAlertSettings })
  alertSettings(@CurrentTenant() tenant: TenantContextOf) {
    return this.lowStock.settings(tenant);
  }

  @Put('alert-settings')
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'Changes the low stock threshold and mail' })
  @ApiResponse({ status: 200, description: 'The settings', standardSchema: StockAlertSettings })
  saveAlertSettings(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: StockAlertSettings }) body: StockAlertSettings,
  ) {
    return this.lowStock.saveSettings(tenant, body);
  }

  @Get()
  @RequirePermission('inventory:adjust')
  @ApiOperation({ summary: 'Stock of every variant (cursor pagination, search by title or SKU)' })
  @ApiResponse({ status: 200, description: 'A page of stock levels', standardSchema: StockPage })
  list(
    @CurrentTenant() tenant: TenantContextOf,
    @Query({ schema: StockListQuery }) query: StockListQuery,
  ) {
    return this.inventory.list(tenant, query);
  }

  @Get('variants/:variantId')
  @RequirePermission('inventory:adjust')
  @ApiOperation({ summary: 'Stock of one variant' })
  @ApiResponse({ status: 200, description: 'The stock level', standardSchema: StockItem })
  @ApiNotFoundResponse({ description: 'No such variant in this store' })
  get(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('variantId', { schema: Id }) variantId: string,
  ) {
    return this.inventory.get(tenant, variantId);
  }

  @Post('variants/:variantId/adjustments')
  @RequirePermission('inventory:adjust')
  @ApiOperation({
    summary:
      'Add or remove stock, or set a counted quantity, with a reason (409 if it would go below zero)',
  })
  @ApiResponse({
    status: 201,
    description: 'The new stock level and the history entry',
    standardSchema: StockAdjustResult,
  })
  @ApiNotFoundResponse({ description: 'No such variant in this store' })
  adjust(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('variantId', { schema: Id }) variantId: string,
    @Body({ schema: StockAdjust }) body: StockAdjust,
  ) {
    return this.inventory.adjust(tenant, variantId, body);
  }

  @Get('variants/:variantId/movements')
  @RequirePermission('inventory:adjust')
  @ApiOperation({ summary: 'History of one variant, newest first (cursor pagination)' })
  @ApiResponse({
    status: 200,
    description: 'A page of stock movements',
    standardSchema: StockMovementPage,
  })
  @ApiNotFoundResponse({ description: 'No such variant in this store' })
  movements(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('variantId', { schema: Id }) variantId: string,
    @Query({ schema: StockMovementListQuery }) query: StockMovementListQuery,
  ) {
    return this.inventory.movements(tenant, variantId, query);
  }
}
