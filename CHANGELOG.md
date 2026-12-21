# Changelog

One section per release, `## <version>`. The release workflow puts the section into the GitHub release notes and refuses to release a version that has none. Every section states the migrations, the `.env` changes, the manual steps and the oldest version that can upgrade directly.

## Unreleased

Shopper accounts can do more: up to 10 saved delivery addresses with a default, chosen at checkout; a wishlist kept on the account and merged with the browser's at sign-in; "Order again" from an order; cancelling an order the store has not confirmed yet (stock returns, the shopper is mailed, a paid order gets a refund record); a list of signed-in devices with sign-out; and deleting the account with an emailed code. Deleting removes the account, its addresses, wishlist, reviews and activity, and blanks name, email, phone, municipality, street and landmark on past orders; order numbers, items, amounts, payments, province and district stay. It waits while an order is under way or a refund is owed. Check with your accountant whether your invoices must keep the buyer's name.

Product recommendations on the home, product, bag, wishlist and empty search pages, a "Recommended for you" order, and a Recommendations page on the dashboard. Shoppers' activity in the store is now kept to make them: see [recommendations.md](docs/architecture/recommendations.md#privacy), and check whether your shoppers must be asked first.

- **Migrations:** `0031_recommendations` to `0035_shopper_self_service`.
- **Settings:** none.
- **Manual steps:** none. The lists made from sales appear after the worker's first round, within minutes.
- **Upgrade from:** 0.1.0.

Also editable text pages (privacy, terms, returns, about, contact) with footer and sitemap links, the store logo as the favicon, product structured data and sharing tags, product specifications and video, and optional Google Analytics and Meta Pixel behind a consent banner.

- **Migrations:** `0035_store_content`.
- **Settings:** no `.env` changes. The analytics ids are set in the dashboard (Settings).
- **Manual steps:** review the page templates (dashboard, Pages) before publishing them. A store that adds analytics should describe it in its privacy page. An install built from its own Dockerfile must ship `apps/web/csp.mjs` beside `server.mjs`.

## 0.1.0

First release: a single-store shop with products, inventory, storefront, cart, checkout (cash on delivery and bank transfer), shopper accounts, orders, invoices, order emails, store settings and one discount code type. Also a Team screen for staff invitations and roles, a new-order email to the store, a switch for cash on delivery, recording paid refunds, blocking a phone or email from ordering, adding options to existing products, a product brand with its filter, product reviews by verified buyers with staff moderation, price phrases in search ("shoes under 2k"), and backup, restore and upgrade scripts.

- **Migrations:** the initial schema, through `0030_product_reviews`.
- **Settings:** see `compose/.env.example`.
- **Manual steps:** none; this is a new install.
- **Upgrade from:** nothing earlier exists.
