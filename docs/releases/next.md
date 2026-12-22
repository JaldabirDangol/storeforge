---
version: next
date: unreleased
upgrade_from: any
migrations: additive
---

## Before you upgrade

First release: install with scripts/install.sh (docs/deployment/self-hosting.md).

## Settings (.env)

First release: `scripts/install.sh` writes `compose/.env` from `.env.example`. Every optional integration is off until its setting is filled in:

- Payments: `KHALTI_SECRET_KEY`, `KHALTI_MODE`, `ESEWA_PRODUCT_CODE`, `ESEWA_SECRET_KEY`, `ESEWA_MODE`, `PAYMENT_HOLD_MINUTES`.
- Text messages: `SMS_DRIVER`, `SPARROW_SMS_TOKEN`, `SPARROW_SMS_FROM`, `SMS_HOURLY_LIMIT`, `SMS_DAILY_LIMIT`.
- Shopper app push notifications: `PUSH_DRIVER`, `EXPO_ACCESS_TOKEN`.
- Error monitoring and limits: `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `RATE_LIMIT_STORE_PER_MINUTE`, `RATE_LIMIT_ADMIN_PER_MINUTE`.
- Installer flags for the optional settings above: `--sms`, `--sparrow-from`, `--khalti-mode`, `--esewa-product-code`, `--esewa-mode`, `--sentry-dsn`, `--sentry-environment`.
- Backups: `BACKUP_REPOSITORY`, `BACKUP_PASSWORD`, `BACKUP_S3_*`, `BACKUP_LOCAL_KEEP_DAYS`.

## Database changes

- `0000_schema_and_organization`: the `app` schema and the organization (store) table.
- `0001_tenant_context_functions`: tenant and user context functions; schema grants for app roles.
- `0002_tenant_settings_and_audit_log`: store settings and audit log tables with row-level security.
- `0003_force_rls_and_grants`: forces row-level security on settings and audit log; grants.
- `0004_staff_auth`: staff users, sessions, members, invitations, verification and rate limits.
- `0005_idempotency_key`: idempotency keys, so a retried API request runs only once.
- `0006_outbox`: outbox table for emails sent by the background worker.
- `0007_tenant_domain`: store domains for host lookup; store contact email and phone.
- `0008_storefront_extras`: promo text, returns link and social links in store settings.
- `0009_catalog`: products, variants, options and categories.
- `0010_product_image`: product images with size, position and alt text.
- `0011_inventory`: stock levels per variant and a history of stock movements.
- `0012_store_settings`: shipping zones and rates, storefront theme, bank transfer instructions.
- `0013_cart`: carts and cart items for guests and signed-in shoppers.
- `0015_shopper_accounts`: shopper accounts, sessions and email sign-in codes.
- `0016_discounts`: discount codes and their redemptions.
- `0017_audit_log_ip`: records the client IP address in the audit log.
- `0018_checkout`: orders, order lines, payments and per-store order numbers.
- `0019_orders_admin`: fulfilments with courier and tracking number, order events, refunds.
- `0020_order_claim`: lets a signed-in shopper claim their earlier guest orders.
- `0026_order_mail`: allows the order status emails in the outbox.
- `0021_product_published_index`: index for listing published products.
- `0027_commerce_gaps`: blocked contacts, cash on delivery switch, refund payment details, more order event types.
- `0028_catalog_revision`: a revision counter per store, so cached catalog pages are replaced when products change.
- `0029_product_brand`: brand on products.
- `0030_product_reviews`: product reviews by shoppers.
- `0031_recommendations`: shopper activity, product pairs and scores for recommendations (see docs/architecture/recommendations.md).
- `0032_home_sections`: configurable home page sections.
- `0033_collections`: collections and their products.
- `0034_menu_appearance`: storefront menu and appearance settings.
- `0035_shopper_self_service`: saved addresses, wishlist, signed-in devices and the code purpose for account deletion.
- `0036_store_content`: text pages, product specifications and video, analytics ids.
- `0037_bulk_and_reports`: low stock alerts, optional cost price per variant and unit cost on order lines.
- `0038_two_factor`: optional two-factor sign-in for staff.
- `0041_sms_and_phone_sign_in`: phone sign-in, text order updates, a customer's email becomes optional.
- `0042_returns`: return requests, policy, exclusions, photos and review photos; drops the one-refund-per-order unique constraint, so an order can have several refunds.
- `0043_search`: search vector, `pg_trgm` extension (in the standard `postgres` image), synonyms and search terms.
- `0044_online_payments`: payment attempts for Khalti and eSewa, provider refund state, payment methods per store.
- `0045_promotions`: promotions and their redemptions, per-customer and first-order limits on discount codes, applied discounts on orders.
- `0046_loyalty_referrals`: loyalty programme, points accounts and entries, referrals.
- `0047_support`: support tickets and messages, FAQ, product questions, staff presence.
- `0048_chat_verification_and_required_two_factor`: email check for guest chat, store setting to require two-factor sign-in.
- `0049_loyalty_adjust`: manual loyalty point adjustments with a note.
- `0050_shopper_push_tokens`: Expo push tokens of the shopper app.

## What's new

- Many stores on one install, each isolated by PostgreSQL row-level security.
- Staff sign-in with invitations and built-in roles.
- Products with variants, options, categories, images and stock tracking.
- Storefront with home, category, product and search pages, sitemap and robots.txt.
- Cart and checkout with flat shipping rates, cash on delivery and bank transfer.
- Shopper accounts with email-code sign-in, order history and guest order claiming.
- Orders in the dashboard: status changes, cancel with restock, tracking number, invoice.
- Order emails sent by the background worker; one discount code type.
- Overview page with four tiles from real order data.
- Production install with Docker Compose and Caddy (automatic HTTPS), backup and restore scripts (database and uploaded files), `upgrade.sh`.
- Online payments with Khalti and eSewa, refunds and a Payments page; optional text messages and phone sign-in through Sparrow SMS.
- Promotions, loyalty points and referrals, a support chat with FAQ and product questions.
- Returns with photos, better search, recommendations, reviews, collections, text pages, bulk tools and reports, optional two-factor sign-in for staff.
- Shopper app for iPhone and Android (`apps/mobile`) with push notifications, not yet tried on a real device.

## Fixes

None (first release).
