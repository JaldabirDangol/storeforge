import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { BulkOrderCancel, BulkOrderResult, BulkOrderStatus } from '@storeforge/contracts';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { ProblemException } from '../../platform/http/index.js';
import { OrdersService } from './orders.service.js';

/**
 * The single-order actions applied to a list. Each order is its own transaction with the same
 * checks, history, audit row and shopper mail as one at a time.
 */
@ApiTags('orders')
@Controller('admin/bulk/orders')
export class BulkOrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post('status')
  @HttpCode(200)
  @RequirePermission('orders:fulfil')
  @ApiOperation({ summary: 'Confirms, ships or delivers many orders' })
  @ApiResponse({ status: 200, description: 'Per order', standardSchema: BulkOrderResult })
  status(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: BulkOrderStatus }) body: BulkOrderStatus,
  ) {
    const act = {
      confirm: (id: string) => this.orders.confirm(tenant, id),
      ship: (id: string) =>
        this.orders.ship(tenant, id, body.courier ? { courier: body.courier } : {}),
      deliver: (id: string) => this.orders.deliver(tenant, id),
    }[body.action];
    return each(body.orderIds, act);
  }

  @Post('cancel')
  @HttpCode(200)
  @RequirePermission('orders:refund')
  @ApiOperation({ summary: 'Cancels many undelivered orders' })
  @ApiResponse({ status: 200, description: 'Per order', standardSchema: BulkOrderResult })
  cancel(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: BulkOrderCancel }) body: BulkOrderCancel,
  ) {
    return each(body.orderIds, (id) => this.orders.cancel(tenant, id, body.reason));
  }
}

async function each(
  ids: readonly string[],
  act: (id: string) => Promise<unknown>,
): Promise<BulkOrderResult> {
  const results: BulkOrderResult['results'] = [];
  for (const orderId of ids) {
    try {
      await act(orderId);
      results.push({ orderId, ok: true, code: null });
    } catch (err) {
      if (!(err instanceof ProblemException)) throw err;
      results.push({ orderId, ok: false, code: err.problem.code });
    }
  }
  const succeeded = results.filter((r) => r.ok).length;
  return { succeeded, failed: results.length - succeeded, results };
}
