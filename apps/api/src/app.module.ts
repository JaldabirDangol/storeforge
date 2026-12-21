import { Module, type DynamicModule } from '@nestjs/common';
import { BulkModule } from './modules/bulk/index.js';
import { CartModule } from './modules/cart/index.js';
import { CheckoutModule } from './modules/checkout/index.js';
import { CatalogModule } from './modules/catalog/index.js';
import { ContentModule } from './modules/content/index.js';
import { CustomersModule } from './modules/customers/index.js';
import { DiscountsModule } from './modules/discounts/index.js';
import { PromotionsModule } from './modules/promotions/index.js';
import { InventoryModule } from './modules/inventory/index.js';
import { LoyaltyModule } from './modules/loyalty/index.js';
import { OrdersModule } from './modules/orders/index.js';
import { PaymentsModule } from './modules/payments/index.js';
import { RecommendationsModule } from './modules/recommendations/index.js';
import { ReturnsModule } from './modules/returns/index.js';
import { ReviewsModule } from './modules/reviews/index.js';
import { SearchModule } from './modules/search/index.js';
import { SettingsModule } from './modules/settings/index.js';
import { SupportModule } from './modules/support/index.js';
import { HealthModule } from './modules/health/health.module.js';
import { StorefrontModule } from './modules/storefront/storefront.module.js';
import { StaffAuthModule } from './platform/auth/index.js';
import { ConfigModule, type AppConfig } from './platform/config/index.js';
import { DbModule } from './platform/db/index.js';
import { HttpPlatformModule } from './platform/http/index.js';
import { IdempotencyModule } from './platform/idempotency/index.js';
import { ApiRateLimitModule } from './platform/rate-limit/index.js';
import { StorageModule } from './platform/storage/index.js';
import { TenancyModule } from './platform/tenancy/index.js';

/**
 * Root module. Built from an already parsed {@link AppConfig} so that main.ts,
 * the OpenAPI emitter and tests each decide where configuration comes from.
 */
@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(config),
        DbModule,
        StorageModule,
        HttpPlatformModule,
        StaffAuthModule,
        ApiRateLimitModule,
        IdempotencyModule,
        TenancyModule,
        HealthModule,
        BulkModule,
        CartModule,
        CheckoutModule,
        CatalogModule,
        ContentModule,
        InventoryModule,
        LoyaltyModule,
        DiscountsModule,
        PromotionsModule,
        OrdersModule,
        PaymentsModule,
        RecommendationsModule,
        ReturnsModule,
        ReviewsModule,
        SearchModule,
        SettingsModule,
        StorefrontModule,
        SupportModule,
        CustomersModule,
      ],
    };
  }
}
