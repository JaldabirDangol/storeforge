import { Module } from '@nestjs/common';
import { RateLimitService } from '../../platform/rate-limit/index.js';
import { CustomersModule } from '../customers/index.js';
import { OrdersModule } from '../orders/index.js';
import { AdminPaymentsController } from './admin-payments.controller.js';
import { PaymentsService } from './payments.service.js';
import { PaymentProviders } from './providers.js';
import { ReconcileController } from './reconcile.controller.js';
import { RefundService } from './refunds.service.js';
import { ShopperPaymentsController, StorePaymentsController } from './store-payments.controller.js';

/** Online payments and refunds. Checkout and returns use it; it places no orders. */
@Module({
  imports: [CustomersModule, OrdersModule],
  controllers: [
    AdminPaymentsController,
    StorePaymentsController,
    ShopperPaymentsController,
    ReconcileController,
  ],
  providers: [PaymentProviders, PaymentsService, RefundService, RateLimitService],
  exports: [PaymentProviders, RefundService],
})
export class PaymentsModule {}
