import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  AdminOrder,
  AdminOrderListQuery,
  AdminOrderPage,
  CancelOrderRequest,
  ConfirmPaymentRequest,
  OrderNoteRequest,
  ShipmentDetails,
} from '@storeforge/contracts';
import { z } from 'zod';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { OrdersService } from './orders.service.js';

const Id = z.uuid();

@ApiTags('orders')
@Controller('admin/orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  @RequirePermission('orders:read')
  @ApiOperation({ summary: 'Orders, newest first (cursor pagination, search and filters)' })
  @ApiResponse({ status: 200, description: 'A page of orders', standardSchema: AdminOrderPage })
  list(
    @CurrentTenant() tenant: TenantContextOf,
    @Query({ schema: AdminOrderListQuery }) query: AdminOrderListQuery,
  ) {
    return this.orders.list(tenant, query);
  }

  @Get(':id')
  @RequirePermission('orders:read')
  @ApiOperation({ summary: 'One order with its payment, shipment and history' })
  @ApiResponse({ status: 200, description: 'The order', standardSchema: AdminOrder })
  @ApiNotFoundResponse({ description: 'No such order in this store' })
  get(@CurrentTenant() tenant: TenantContextOf, @Param('id', { schema: Id }) id: string) {
    return this.orders.get(tenant, id);
  }

  @Post(':id/confirm')
  @HttpCode(200)
  @RequirePermission('orders:fulfil')
  @ApiOperation({ summary: 'Confirms a pending order' })
  @ApiResponse({ status: 200, description: 'The order', standardSchema: AdminOrder })
  @ApiNotFoundResponse({ description: 'No such order in this store' })
  @ApiConflictResponse({ description: 'INVALID_ORDER_STATE' })
  confirm(@CurrentTenant() tenant: TenantContextOf, @Param('id', { schema: Id }) id: string) {
    return this.orders.confirm(tenant, id);
  }

  @Post(':id/ship')
  @HttpCode(200)
  @RequirePermission('orders:fulfil')
  @ApiOperation({ summary: 'Hands a confirmed order to the courier' })
  @ApiResponse({ status: 200, description: 'The order', standardSchema: AdminOrder })
  @ApiNotFoundResponse({ description: 'No such order in this store' })
  @ApiConflictResponse({ description: 'INVALID_ORDER_STATE' })
  ship(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: ShipmentDetails }) body: ShipmentDetails,
  ) {
    return this.orders.ship(tenant, id, body);
  }

  @Post(':id/deliver')
  @HttpCode(200)
  @RequirePermission('orders:fulfil')
  @ApiOperation({ summary: 'Marks a shipped order delivered' })
  @ApiResponse({ status: 200, description: 'The order', standardSchema: AdminOrder })
  @ApiNotFoundResponse({ description: 'No such order in this store' })
  @ApiConflictResponse({ description: 'INVALID_ORDER_STATE' })
  deliver(@CurrentTenant() tenant: TenantContextOf, @Param('id', { schema: Id }) id: string) {
    return this.orders.deliver(tenant, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermission('orders:refund')
  @ApiOperation({ summary: 'Cancels an undelivered order: restocks, returns the discount use' })
  @ApiResponse({ status: 200, description: 'The order', standardSchema: AdminOrder })
  @ApiNotFoundResponse({ description: 'No such order in this store' })
  @ApiConflictResponse({ description: 'INVALID_ORDER_STATE' })
  cancel(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: CancelOrderRequest }) body: CancelOrderRequest,
  ) {
    return this.orders.cancel(tenant, id, body.reason);
  }

  @Post(':id/payment/confirm')
  @HttpCode(200)
  @RequirePermission('payments:confirm')
  @ApiOperation({ summary: 'Marks the payment received' })
  @ApiResponse({ status: 200, description: 'The order', standardSchema: AdminOrder })
  @ApiNotFoundResponse({ description: 'No such order in this store' })
  @ApiConflictResponse({ description: 'INVALID_ORDER_STATE' })
  confirmPayment(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: ConfirmPaymentRequest }) body: ConfirmPaymentRequest,
  ) {
    return this.orders.confirmPayment(tenant, id, body);
  }

  @Post(':id/notes')
  @HttpCode(200)
  @RequirePermission('orders:fulfil')
  @ApiOperation({ summary: 'Adds a staff note to the history' })
  @ApiResponse({ status: 200, description: 'The order', standardSchema: AdminOrder })
  @ApiNotFoundResponse({ description: 'No such order in this store' })
  @ApiConflictResponse({ description: 'INVALID_ORDER_STATE' })
  addNote(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: OrderNoteRequest }) body: OrderNoteRequest,
  ) {
    return this.orders.addNote(tenant, id, body.note);
  }

  @Patch(':id/fulfillment')
  @HttpCode(200)
  @RequirePermission('orders:fulfil')
  @ApiOperation({ summary: 'Corrects the courier or tracking number' })
  @ApiResponse({ status: 200, description: 'The order', standardSchema: AdminOrder })
  @ApiNotFoundResponse({ description: 'No such order in this store' })
  @ApiConflictResponse({ description: 'INVALID_ORDER_STATE' })
  updateShipment(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: ShipmentDetails }) body: ShipmentDetails,
  ) {
    return this.orders.updateShipment(tenant, id, body);
  }
}
