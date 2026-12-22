import type { NestExpressApplication } from '@nestjs/platform-express';
import { readFile } from 'node:fs/promises';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app.js';
import { OPENAPI_EMIT_CONFIG, buildOpenApiDocument } from '../src/platform/http/index.js';
import { createTestApp } from './support/app.js';
import { testConfig } from './support/config.js';

describe('OpenAPI document', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createApp(OPENAPI_EMIT_CONFIG, { logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('is OpenAPI 3.1 with the routes and problem responses', () => {
    const doc = buildOpenApiDocument(app);
    expect(doc.openapi).toBe('3.1.0');
    expect(Object.keys(doc.paths).sort()).toEqual([
      '/api/v1/admin/blocked-contacts',
      '/api/v1/admin/blocked-contacts/{id}',
      '/api/v1/admin/bulk/orders/cancel',
      '/api/v1/admin/bulk/orders/status',
      '/api/v1/admin/bulk/prices',
      '/api/v1/admin/bulk/products/export',
      '/api/v1/admin/bulk/products/import',
      '/api/v1/admin/bulk/stock',
      '/api/v1/admin/bulk/variants',
      '/api/v1/admin/categories',
      '/api/v1/admin/categories/{id}',
      '/api/v1/admin/categories/{id}/publish',
      '/api/v1/admin/categories/{id}/unpublish',
      '/api/v1/admin/collections',
      '/api/v1/admin/collections/{id}',
      '/api/v1/admin/customers',
      '/api/v1/admin/customers/{id}',
      '/api/v1/admin/customers/{id}/orders',
      '/api/v1/admin/discounts',
      '/api/v1/admin/discounts/{id}',
      '/api/v1/admin/inventory',
      '/api/v1/admin/inventory/alert-settings',
      '/api/v1/admin/inventory/low-stock',
      '/api/v1/admin/inventory/variants/{variantId}',
      '/api/v1/admin/inventory/variants/{variantId}/adjustments',
      '/api/v1/admin/inventory/variants/{variantId}/movements',
      '/api/v1/admin/loyalty',
      '/api/v1/admin/loyalty/customers/{id}',
      '/api/v1/admin/loyalty/customers/{id}/adjust',
      '/api/v1/admin/me',
      '/api/v1/admin/media/{assetKey}/{file}',
      '/api/v1/admin/orders',
      '/api/v1/admin/orders/invoice-logo/{assetKey}/{file}',
      '/api/v1/admin/orders/{id}',
      '/api/v1/admin/orders/{id}/cancel',
      '/api/v1/admin/orders/{id}/confirm',
      '/api/v1/admin/orders/{id}/deliver',
      '/api/v1/admin/orders/{id}/fulfillment',
      '/api/v1/admin/orders/{id}/invoice',
      '/api/v1/admin/orders/{id}/notes',
      '/api/v1/admin/orders/{id}/payment/confirm',
      '/api/v1/admin/orders/{id}/payments',
      '/api/v1/admin/orders/{id}/refund/paid',
      '/api/v1/admin/orders/{id}/refunds',
      '/api/v1/admin/orders/{id}/refunds/{refundId}/send',
      '/api/v1/admin/orders/{id}/ship',
      '/api/v1/admin/overview/refunds-owed',
      '/api/v1/admin/overview/sales',
      '/api/v1/admin/pages',
      '/api/v1/admin/pages/{slug}',
      '/api/v1/admin/payments',
      '/api/v1/admin/payments/{attemptId}/check',
      '/api/v1/admin/payments/{attemptId}/resolve',
      '/api/v1/admin/products',
      '/api/v1/admin/products/{id}',
      '/api/v1/admin/products/{id}/images',
      '/api/v1/admin/products/{id}/images/order',
      '/api/v1/admin/products/{id}/images/{imageId}',
      '/api/v1/admin/products/{id}/options',
      '/api/v1/admin/products/{id}/options/{optionId}',
      '/api/v1/admin/products/{id}/publish',
      '/api/v1/admin/products/{id}/unpublish',
      '/api/v1/admin/products/{id}/variants',
      '/api/v1/admin/products/{id}/variants/{variantId}',
      '/api/v1/admin/promotions',
      '/api/v1/admin/promotions/{id}',
      '/api/v1/admin/recommendations/performance',
      '/api/v1/admin/reports/orders/export',
      '/api/v1/admin/reports/sales',
      '/api/v1/admin/returns',
      '/api/v1/admin/returns/photos/{assetKey}/{file}',
      '/api/v1/admin/returns/policy',
      '/api/v1/admin/returns/products/{productId}',
      '/api/v1/admin/returns/{id}',
      '/api/v1/admin/returns/{id}/approve',
      '/api/v1/admin/returns/{id}/cancel',
      '/api/v1/admin/returns/{id}/receive',
      '/api/v1/admin/returns/{id}/refund',
      '/api/v1/admin/returns/{id}/refund/paid',
      '/api/v1/admin/returns/{id}/reject',
      '/api/v1/admin/reviews',
      '/api/v1/admin/reviews/photos/{assetKey}/{file}',
      '/api/v1/admin/reviews/{id}',
      '/api/v1/admin/search/report',
      '/api/v1/admin/search/synonyms',
      '/api/v1/admin/search/synonyms/{id}',
      '/api/v1/admin/settings',
      '/api/v1/admin/settings/appearance',
      '/api/v1/admin/settings/homepage',
      '/api/v1/admin/settings/menu',
      '/api/v1/admin/settings/payments',
      '/api/v1/admin/settings/security',
      '/api/v1/admin/settings/theme',
      '/api/v1/admin/settings/theme/logo',
      '/api/v1/admin/settings/theme/logo/{assetKey}/{file}',
      '/api/v1/admin/shipping-zones',
      '/api/v1/admin/shipping-zones/{id}',
      '/api/v1/admin/support/assignees',
      '/api/v1/admin/support/faq',
      '/api/v1/admin/support/faq/{id}',
      '/api/v1/admin/support/presence',
      '/api/v1/admin/support/questions',
      '/api/v1/admin/support/questions/{id}',
      '/api/v1/admin/support/settings',
      '/api/v1/admin/support/tickets',
      '/api/v1/admin/support/tickets/{id}',
      '/api/v1/admin/support/tickets/{id}/messages',
      '/api/v1/health/live',
      '/api/v1/health/ready',
      '/api/v1/store/activity',
      '/api/v1/store/auth/code',
      '/api/v1/store/auth/logout',
      '/api/v1/store/auth/methods',
      '/api/v1/store/auth/phone/code',
      '/api/v1/store/auth/phone/verify',
      '/api/v1/store/auth/verify',
      '/api/v1/store/cart',
      '/api/v1/store/cart/items',
      '/api/v1/store/cart/items/{itemId}',
      '/api/v1/store/categories/{slug}',
      '/api/v1/store/checkout',
      '/api/v1/store/checkout/quote',
      '/api/v1/store/collections/{slug}',
      '/api/v1/store/home',
      '/api/v1/store/logo/{assetKey}/{file}',
      '/api/v1/store/me',
      '/api/v1/store/me/addresses',
      '/api/v1/store/me/addresses/{id}',
      '/api/v1/store/me/deletion',
      '/api/v1/store/me/deletion/code',
      '/api/v1/store/me/email',
      '/api/v1/store/me/email/code',
      '/api/v1/store/me/loyalty',
      '/api/v1/store/me/orders',
      '/api/v1/store/me/orders/{id}',
      '/api/v1/store/me/orders/{id}/cancel',
      '/api/v1/store/me/orders/{id}/pay',
      '/api/v1/store/me/orders/{id}/reorder',
      '/api/v1/store/me/orders/{orderId}/returns',
      '/api/v1/store/me/orders/{orderId}/returns/{returnId}/cancel',
      '/api/v1/store/me/orders/{orderId}/returns/{returnId}/photos',
      '/api/v1/store/me/phone',
      '/api/v1/store/me/phone/code',
      '/api/v1/store/me/push-tokens',
      '/api/v1/store/me/questions/{slug}',
      '/api/v1/store/me/reviews/{slug}',
      '/api/v1/store/me/reviews/{slug}/photos',
      '/api/v1/store/me/reviews/{slug}/photos/{photoId}',
      '/api/v1/store/me/sessions',
      '/api/v1/store/me/sessions/sign-out-others',
      '/api/v1/store/me/sessions/{id}',
      '/api/v1/store/me/tickets',
      '/api/v1/store/me/wishlist',
      '/api/v1/store/me/wishlist/{slug}',
      '/api/v1/store/media/{assetKey}/{file}',
      '/api/v1/store/orders/{orderId}',
      '/api/v1/store/orders/{orderId}/pay',
      '/api/v1/store/orders/{orderId}/returns',
      '/api/v1/store/orders/{orderId}/returns/{returnId}/cancel',
      '/api/v1/store/orders/{orderId}/returns/{returnId}/photos',
      '/api/v1/store/pages/{slug}',
      '/api/v1/store/payments/{attemptId}/return',
      '/api/v1/store/products/{slug}',
      '/api/v1/store/recommendations',
      '/api/v1/store/recommendations/{strategy}',
      '/api/v1/store/review-photos/{assetKey}/{file}',
      '/api/v1/store/search',
      '/api/v1/store/search/suggest',
      '/api/v1/store/sitemap',
      '/api/v1/store/storefront',
      '/api/v1/store/support/faq',
      '/api/v1/store/support/questions/{slug}',
      '/api/v1/store/support/status',
      '/api/v1/store/support/tickets',
      '/api/v1/store/support/tickets/{id}',
      '/api/v1/store/support/tickets/{id}/messages',
      '/api/v1/store/support/tickets/{id}/verify',
      '/api/v1/store/support/tickets/{id}/verify/resend',
    ]);
    expect(doc.components?.schemas).toHaveProperty('StaffMe');
    expect(doc.components?.schemas).toHaveProperty('Storefront');
    expect(doc.components?.schemas).toHaveProperty('Product');
    expect(doc.components?.schemas).toHaveProperty('Category');
    expect(doc.components?.schemas).toHaveProperty('ProblemDetails');
    expect(doc.components?.schemas).toHaveProperty('HealthStatus');
    expect(JSON.stringify(doc)).not.toContain('#/$defs/');
  });

  it('matches the committed apps/api/openapi.json (run `bun run openapi:emit`)', async () => {
    const committed = JSON.parse(
      await readFile(new URL('../openapi.json', import.meta.url), 'utf8'),
    ) as unknown;
    expect(JSON.parse(JSON.stringify(buildOpenApiDocument(app)))).toEqual(committed);
  });
});

describe('/api/v1/docs', () => {
  it('serves Swagger UI and the JSON document outside production', async () => {
    const app = await createTestApp(testConfig({ nodeEnv: 'development' }));
    try {
      const ui = await request(app.getHttpServer()).get('/api/v1/docs/').expect(200);
      expect(ui.text).toContain('swagger');
      const json = await request(app.getHttpServer()).get('/api/v1/docs/openapi.json').expect(200);
      expect(json.body.openapi).toBe('3.1.0');
    } finally {
      await app.close();
    }
  });

  it('is not served in production', async () => {
    const app = await createTestApp(testConfig({ nodeEnv: 'production' }));
    try {
      const res = await request(app.getHttpServer()).get('/api/v1/docs/');
      expect(res.status).toBe(404);
      expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    } finally {
      await app.close();
    }
  });
});
