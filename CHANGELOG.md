# Changelog

One section per release, `## <version>`. The release workflow puts the section into the GitHub release notes and refuses to release a version that has none. Every section states the migrations, the `.env` changes, the manual steps and the oldest version that can upgrade directly.

## Unreleased

Gaps closed for staff. Staff can file a return for a shopper who asked by phone or at the counter, from the order page of a delivered order; it goes through the same checks as the shopper's own request (time window, units left, products that cannot be returned, one waiting return at a time) and the same refund caps later, and the history and audit log say who filed it. The customer page shows the customer's points balance and ledger, and owners and admins (the new permission `loyalty:adjust`) can add or take off points with a required reason; each adjustment is audited, the ledger keeps the reason, and a balance never goes below zero. The worker now keeps asking the provider about a closed payment attempt that has a provider reference for 7 days after it expired (every 5 minutes on the first day, then hourly), so a payment that arrives after its order was cancelled is found without anyone re-checking it, and a refund is recorded once. The dashboard overview shows a "Needs refund" notice for every refund still to be sent back, marking those for late payments. After the 7 days only a person re-checking the attempt on the Payments page finds a late payment.

- **Migrations:** `0049_loyalty_adjust` (a points entry type `adjust` and a `note` column).
- **Settings:** none. The order contract's lines now carry `id` and `returnable`.
- **Manual steps:** none.

Guest live chat now proves the address: a guest who starts a chat is mailed a six-digit code (15 minutes, five tries, a new one on request) and sees no staff reply until it is entered, so nobody can read replies meant for another person's address through the chat token. Staff replies are not mailed to an unproven chat address, and an unproven chat never appears in a shopper's account, whose address it names. Signed-in shoppers are verified at once; staff still see unproven senders marked. An owner with two-factor on can require two-factor of every staff member (Sign-in security page, audited): members without it can open nothing but its setup until it is on, and the owner cannot switch it on without having it themselves. Staff mobile sign-in on the api host (including its two-factor step) is still not built; docs/security/authentication.md lists exactly what it needs. `install.sh` and `bun run local` now ask for, or take as flags and environment variables, the optional text message, Khalti, eSewa and Sentry settings (all off when blank).

- **Migrations:** `0048_chat_verification_and_required_two_factor`.
- **Settings:** none required. New `install.sh` flags `--sms`, `--sparrow-from`, `--khalti-mode`, `--esewa-product-code`, `--esewa-mode`, `--sentry-dsn`, `--sentry-environment`.
- **Manual steps:** none. Chats started before this upgrade by guests stay unverified (staff replies to them are held back). `GET /admin/me` now has `twoFactor`, and `POST /store/support/tickets` and the ticket reads have `verified`.
