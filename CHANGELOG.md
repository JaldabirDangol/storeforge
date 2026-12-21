# Changelog

One section per release, `## <version>`. The release workflow puts the section into the GitHub release notes and refuses to release a version that has none. Every section states the migrations, the `.env` changes, the manual steps and the oldest version that can upgrade directly.

## Unreleased

Optional two-factor sign-in for staff (authenticator app and recovery codes), optional error monitoring through a Sentry-compatible DSN, general request limits on the dashboard and storefront apis, and a 1 MiB body limit at Caddy except for image uploads.

- **Migrations:** `0035_two_factor`.
- **Settings:** optional `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `RATE_LIMIT_STORE_PER_MINUTE`, `RATE_LIMIT_ADMIN_PER_MINUTE`.
- **Manual steps:** restart Caddy (`docker compose restart caddy`) to apply the new body limits.

Product recommendations on the home, product, bag, wishlist and empty search pages, a "Recommended for you" order, and a Recommendations page on the dashboard. Shoppers' activity in the store is now kept to make them: see [recommendations.md](docs/architecture/recommendations.md#privacy), and check whether your shoppers must be asked first.

- **Migrations:** `0031_recommendations`.
- **Settings:** none.
- **Manual steps:** none. The lists made from sales appear after the worker's first round, within minutes.
- **Upgrade from:** 0.1.0.

## 0.1.0

First release: a single-store shop with products, inventory, storefront, cart, checkout (cash on delivery and bank transfer), shopper accounts, orders, invoices, order emails, store settings and one discount code type. Also a Team screen for staff invitations and roles, a new-order email to the store, a switch for cash on delivery, recording paid refunds, blocking a phone or email from ordering, adding options to existing products, a product brand with its filter, product reviews by verified buyers with staff moderation, price phrases in search ("shoes under 2k"), and backup, restore and upgrade scripts.

- **Migrations:** the initial schema, through `0030_product_reviews`.
- **Settings:** see `compose/.env.example`.
- **Manual steps:** none; this is a new install.
- **Upgrade from:** nothing earlier exists.
