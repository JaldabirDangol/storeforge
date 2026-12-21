# Changelog

One section per release, `## <version>`. The release workflow puts the section into the GitHub release notes and refuses to release a version that has none. Every section states the migrations, the `.env` changes, the manual steps and the oldest version that can upgrade directly.

## Unreleased

Running the shop in bulk: low stock alerts (a list on the overview and one email per item to the store's contact address), product import and export as CSV with a check before anything is written, bulk price and stock changes, order export and bulk order actions, packing slips and shipping labels, and a sales report with profit from an optional cost price per variant. CSV files are guarded against spreadsheet formulas.

- **Migrations:** `0035_bulk_and_reports`.
- **Settings:** none in `.env`. The low stock level (default 5, email on) is set on the Stock page.
- **Manual steps:** none. Profit counts only items sold after a cost price was entered.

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
