# Changelog

One section per release, `## <version>`. The release workflow puts the section into the GitHub release notes and refuses to release a version that has none. Every section states the migrations, the `.env` changes, the manual steps and the oldest version that can upgrade directly.

## Unreleased

Guest live chat now proves the address: a guest who starts a chat is mailed a six-digit code (15 minutes, five tries, a new one on request) and sees no staff reply until it is entered, so nobody can read replies meant for another person's address through the chat token. Staff replies are not mailed to an unproven chat address, and an unproven chat never appears in a shopper's account, whose address it names. Signed-in shoppers are verified at once; staff still see unproven senders marked. An owner with two-factor on can require two-factor of every staff member (Sign-in security page, audited): members without it can open nothing but its setup until it is on, and the owner cannot switch it on without having it themselves. Staff mobile sign-in on the api host (including its two-factor step) is still not built; docs/security/authentication.md lists exactly what it needs. `install.sh` and `bun run local` now ask for, or take as flags and environment variables, the optional text message, Khalti, eSewa and Sentry settings (all off when blank).

- **Migrations:** `0048_chat_verification_and_required_two_factor`.
- **Settings:** none required. New `install.sh` flags `--sms`, `--sparrow-from`, `--khalti-mode`, `--esewa-product-code`, `--esewa-mode`, `--sentry-dsn`, `--sentry-environment`.
- **Manual steps:** none. Chats started before this upgrade by guests stay unverified (staff replies to them are held back). `GET /admin/me` now has `twoFactor`, and `POST /store/support/tickets` and the ticket reads have `verified`.

Customer support: a Help page with a contact form that opens a ticket, linked to the shopper's order when it is theirs; a private ticket link by email (a guest's contact-form link goes only to the address given, and tickets whose address is unproven are marked "Unverified sender" to staff) and a Messages tab in the account; live chat (by polling) while staff are taking chats, with a ticket and email when they are not; a Support inbox with internal notes, assignment, priority and status; email notices to shoppers, assignees and the store; product questions answered and moderated by staff; and an FAQ page. Forms are rate limited, carry a hidden field against bots and refuse messages full of links. There is no chatbot. Deleting an account deletes its tickets, messages and questions. Staff can now mark an online payment that "needs a look" as resolved, with a note; until then it blocks account deletion. The worker removes expired rate limit counters.

- **Migrations:** `0047_support`.
- **Settings:** none in `.env`. Live chat is off until switched on on the Support page. The new permission `support:handle` belongs to every staff role; editing the FAQ and switching chat on need `settings:manage`.
- **Manual steps:** none.

Loyalty points and referrals, off until the store turns them on under Loyalty on the dashboard. Signed-in shoppers earn points on an order once it is delivered, paid for and past the return window, spend them on goods (never delivery) at checkout, and see their balance, history and expiry on a Points page. Cancelling gives spent points back; refunds take earned points back and give spent ones back in proportion (a refund made without a return counts only beyond the delivery fee), and the balance can go below zero when points already spent are taken back. Referral codes and links reward both people after the friend's first delivered order; the store sets the points, the smallest order that counts and the most referrals per shopper. Guests earn and spend nothing. Deleting an account deletes its points, code and history.

- **Migrations:** `0046_loyalty_referrals`.
- **Settings:** none in `.env`.
- **Manual steps:** none.

Offers without a code, on a new Offers page: flash sales with a countdown and an optional sale stock, percent or fixed discounts by product, category or brand, spend-and-save, quantity tiers, buy X get Y, bundles and free delivery rules. Discount codes can now give free delivery, be limited per customer, or work on a first order only. The home page can show running flash sales. Stacking: each item gets the one item offer that saves most, then the best spend-and-save offer, then one code; free delivery adds to all of them. Each order keeps what was applied and each line's share, so a returned item refunds what was paid for it. Offers with a per-customer limit need a signed-in shopper. Listing price filters and sorting use the price before offers.

- **Migrations:** `0045_promotions`.
- **Settings:** none.
- **Manual steps:** none. A home page you have arranged yourself does not get the flash sale section until you add it.

Shoppers can pay online with Khalti or eSewa. An order counts as paid only after the server has asked the provider and the amount matches. An unpaid online order keeps its stock for 60 minutes, then is cancelled and the stock returns; while the provider is undecided or not answering, it is kept. An expired attempt whose provider is no longer set up, or is set to another mode, waits for staff on the Payments page. Before an order is cancelled for non-payment its earlier attempts are asked about once more. The dashboard has a Payments page, the attempts and refunds of each order, partial refunds, and refunds sent through Khalti (eSewa has no refund API: send the money and record it). Fonepay is not supported: it publishes no integration documentation. Refunds of returns come out of the same total, so they and the other refunds of an order never exceed what was paid, and can be sent through Khalti too. An account cannot be deleted while a payment is under way. Neither provider has been tried against its real sandbox yet: do that with your test keys before going live.

- **Migrations:** `0044_online_payments`.
- **Settings:** optional `KHALTI_SECRET_KEY` and `KHALTI_MODE`; `ESEWA_PRODUCT_CODE`, `ESEWA_SECRET_KEY` and `ESEWA_MODE`; `PAYMENT_HOLD_MINUTES`. A provider is off until its values are set and it is switched on under Settings.
- **Manual steps:** the worker now calls the api to reconcile payments. `compose.yml` sets `API_INTERNAL_URL` for it; a compose file of your own must set it too (and pass the payment settings to the api).
Optional text messages through Sparrow SMS: shoppers can sign up and sign in with a Nepali mobile number, add a number to an email account (or an email address to a phone account), and the store can text order updates that shoppers may turn off. Texts are limited per number, per client address and per store.

- **Migrations:** `0041_sms_and_phone_sign_in`. A customer's email is now optional.
- **Settings:** optional `SMS_DRIVER`, `SPARROW_SMS_TOKEN`, `SPARROW_SMS_FROM`, `SMS_HOURLY_LIMIT`, `SMS_DAILY_LIMIT`.
- **Manual steps:** none unless you turn texts on: see [self-hosting](docs/deployment/self-hosting.md#text-messages-optional).

Returns: once the store turns them on and sets a window in days, shoppers can ask to return delivered items with a reason and up to 5 photos, from their account or from the order link. Staff approve or decline, record the items as restocked or written off, and refund all, part or none, never more than was paid for them plus delivery; the refund is sent by hand and recorded, as for cancelled orders. Shoppers are mailed at each step and the store is mailed about new requests. Single products can be excluded from returns. An account with an open return or unsent refund cannot be deleted yet; deleting it removes its return and review photos and the shopper's notes. Shoppers can also add up to 4 photos to a review. Sales reports subtract refunds, counted against the day the order was placed.

- **Migrations:** `0042_returns`.
- **Settings:** none in `.env`. The return policy is set on the Returns page; it is off by default.
- **Manual steps:** restart Caddy (`docker compose restart caddy`) so photo uploads above 1 MiB are accepted.

Better search: best matches first, matching in product descriptions and specifications, forgiveness for typos, synonyms you set yourself, suggestions while typing, popular searches, and a Search page on the dashboard showing what shoppers could not find (only the words and the day are kept). Shoppers can also compare up to four products side by side.

- **Migrations:** `0043_search`.
- **Settings:** none.
- **Manual steps:** none. The migration installs the `pg_trgm` extension, which the standard `postgres` image includes.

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
