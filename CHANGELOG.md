# Changelog

One section per release, `## <version>`. The release workflow puts the section into the GitHub release notes and refuses to release a version that has none. Every section states the migrations, the `.env` changes, the manual steps and the oldest version that can upgrade directly.

## Unreleased

Shoppers can pay online with Khalti or eSewa. An order counts as paid only after the server has asked the provider and the amount matches. An unpaid online order keeps its stock for 60 minutes, then is cancelled and the stock returns; while the provider is undecided or not answering, it is kept. The dashboard has a Payments page, the attempts and refunds of each order, partial refunds, and refunds sent through Khalti (eSewa has no refund API: send the money and record it). Fonepay is not supported: it publishes no integration documentation. Neither provider has been tried against its real sandbox yet: do that with your test keys before going live.

- **Migrations:** `0039_online_payments`.
- **Settings:** optional `KHALTI_SECRET_KEY` and `KHALTI_MODE`; `ESEWA_PRODUCT_CODE`, `ESEWA_SECRET_KEY` and `ESEWA_MODE`; `PAYMENT_HOLD_MINUTES`. A provider is off until its values are set and it is switched on under Settings.
- **Manual steps:** the worker now calls the api to reconcile payments. `compose.yml` sets `API_INTERNAL_URL` for it; a compose file of your own must set it too (and pass the payment settings to the api).

Shopper accounts can do more: up to 10 saved delivery addresses with a default, chosen at checkout; a wishlist kept on the account and merged with the browser's at sign-in; "Order again" from an order; cancelling an order the store has not confirmed yet (stock returns, the shopper is mailed, a paid order gets a refund record); a list of signed-in devices with sign-out; and deleting the account with an emailed code. Deleting removes the account, its addresses, wishlist, reviews and activity, and blanks name, email, phone, municipality, street and landmark on past orders; order numbers, items, amounts, payments, province and district stay. It waits while an order is not yet delivered or paid for, or a refund is owed. Check with your accountant whether your invoices must keep the buyer's name.

Running the shop in bulk: low stock alerts (a list on the overview and one email per item to the store's contact address), product import and export as CSV with a check before anything is written, bulk price and stock changes, order export and bulk order actions, packing slips and shipping labels, and a sales report with profit from an optional cost price per variant. CSV files are guarded against spreadsheet formulas.

- **Migrations:** `0037_bulk_and_reports`.
- **Settings:** none in `.env`. The low stock level (default 5, email on) is set on the Stock page.
- **Manual steps:** none. Profit counts only items sold after a cost price was entered.

Optional two-factor sign-in for staff (authenticator app and recovery codes), optional error monitoring through a Sentry-compatible DSN, general request limits on the dashboard and storefront apis, and a 1 MiB body limit at Caddy except for image uploads.

- **Migrations:** `0038_two_factor`.
- **Settings:** optional `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `RATE_LIMIT_STORE_PER_MINUTE`, `RATE_LIMIT_ADMIN_PER_MINUTE`.
- **Manual steps:** restart Caddy (`docker compose restart caddy`) to apply the new body limits.

Product recommendations on the home, product, bag, wishlist and empty search pages, a "Recommended for you" order, and a Recommendations page on the dashboard. Shoppers' activity in the store is now kept to make them: see [recommendations.md](docs/architecture/recommendations.md#privacy), and check whether your shoppers must be asked first.

- **Migrations:** `0031_recommendations` to `0035_shopper_self_service`.
- **Settings:** none.
- **Manual steps:** none. The lists made from sales appear after the worker's first round, within minutes.
- **Upgrade from:** 0.1.0.

Also editable text pages (privacy, terms, returns, about, contact) with footer and sitemap links, the store logo as the favicon, product structured data and sharing tags, product specifications and video, and optional Google Analytics and Meta Pixel behind a consent banner.

- **Migrations:** `0036_store_content`.
- **Settings:** no `.env` changes. The analytics ids are set in the dashboard (Settings).
- **Manual steps:** review the page templates (dashboard, Pages) before publishing them. A store that adds analytics should describe it in its privacy page. An install built from its own Dockerfile must ship `apps/web/csp.mjs` beside `server.mjs`.

## 0.1.0

First release: a single-store shop with products, inventory, storefront, cart, checkout (cash on delivery and bank transfer), shopper accounts, orders, invoices, order emails, store settings and one discount code type. Also a Team screen for staff invitations and roles, a new-order email to the store, a switch for cash on delivery, recording paid refunds, blocking a phone or email from ordering, adding options to existing products, a product brand with its filter, product reviews by verified buyers with staff moderation, price phrases in search ("shoes under 2k"), and backup, restore and upgrade scripts.

- **Migrations:** the initial schema, through `0030_product_reviews`.
- **Settings:** see `compose/.env.example`.
- **Manual steps:** none; this is a new install.
- **Upgrade from:** nothing earlier exists.
