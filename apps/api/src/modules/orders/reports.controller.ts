import { Controller, Get, Query, Res } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { OrderExportQuery, SalesReport, SalesReportQuery } from '@storeforge/contracts';
import type { Response } from 'express';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { sendCsv } from '../../platform/http/index.js';
import { ReportsService } from './reports.service.js';

@ApiTags('reports')
@Controller('admin/reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  /** Cost and profit: needs the catalog's read right as well, so staff do not see them. */
  @Get('sales')
  @RequirePermission('orders:read', 'products:read')
  @ApiOperation({ summary: 'Sales, profit and best and worst sellers for a range of days' })
  @ApiResponse({ status: 200, description: 'The report', standardSchema: SalesReport })
  sales(
    @CurrentTenant() tenant: TenantContextOf,
    @Query({ schema: SalesReportQuery }) query: SalesReportQuery,
  ) {
    return this.reports.sales(tenant, query);
  }

  /** Customers' names and addresses in bulk, hence `customers:export`. */
  @Get('orders/export')
  @RequirePermission('orders:read', 'customers:export')
  @ApiOperation({ summary: 'Orders as CSV, oldest first' })
  @ApiOkResponse({
    description: 'The CSV file',
    content: { 'text/csv': { schema: { type: 'string' } } },
  })
  @ApiConflictResponse({ description: 'EXPORT_TOO_LARGE' })
  async exportOrders(
    @CurrentTenant() tenant: TenantContextOf,
    @Query({ schema: OrderExportQuery }) query: OrderExportQuery,
    @Res() res: Response,
  ): Promise<void> {
    sendCsv(res, 'orders.csv', await this.reports.exportOrders(tenant, query));
  }
}
