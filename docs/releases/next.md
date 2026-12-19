---
version: next
date: unreleased
upgrade_from: any
migrations: additive
---

## Before you upgrade

First release: install with scripts/install.sh (docs/deployment/self-hosting.md).

## Settings (.env)

None (first release).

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
- Production install with Docker Compose and Caddy (automatic HTTPS), backup and restore scripts.

## Fixes

None (first release).
