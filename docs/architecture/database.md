# Database ERD and schema

> Part of the Phase 0 architecture approved by the owner on 17 December 2026. Source: the Phase 0 architecture proposal (full copy in `docs/_source/phase0-architecture-proposal.md`).

### 3. Database ERD and schema proposal

About 40 tables in eight groups; every business-owned table carries `tenant_id` and is covered by an RLS policy. The tenant is Better Auth’s `organization` row, so tenancy, membership and roles share one source of truth.

**Conventions for every table**

- Primary keys: UUIDv7 (time-ordered, index-friendly, safe to expose). Human-facing numbers (order #1042) are separate per-tenant sequences.
- `tenant_id uuid not null` on every tenant-owned table, first column in every composite index and unique constraint, for example `unique (tenant_id, sku)` and `unique (tenant_id, slug)`.
- Composite foreign keys `(tenant_id, x_id)` between tenant tables, so a row can never point at another tenant’s row even if application code is wrong.
- `created_at`, `updated_at` as `timestamptz`; soft delete (`archived_at`) only on catalog and customers, never on orders or payments.
- Money: `bigint` minor units + `char(3)` currency. Status columns: PostgreSQL enums or `text` with check constraints.
- Orders and order lines store snapshots (title, SKU, price, address) so later product edits never rewrite history.

**Tables by group**

| Group | Tables | Notes |
| --- | --- | --- |
| Staff auth (Better Auth) | `user`, `session`, `account`, `verification`, `two_factor`, `apikey` | Global, not tenant-scoped. `user` = staff and business owners only. |
| Tenancy and RBAC (Better Auth org plugin) | `organization` (= tenant), `member`, `invitation`, `organization_role` | Custom roles live in `organization_role` per tenant. |
| Business settings | `tenant_settings`, `tenant_domain`, `tenant_module`, `storefront_theme`, `storefront_page`, `navigation_menu` | Currency, timezone, locale, branding tokens, enabled modules, homepage sections as typed JSON |
| Catalog | `product`, `product_option`, `product_option_value`, `product_variant`, `variant_option_value`, `product_image`, `category`, `product_category`, `collection`, `collection_product`, `media_asset` | A simple product has exactly one default variant, so price, SKU and stock always live on the variant |
| Inventory | `inventory_level`, `inventory_movement`, `stock_location` | One default location in MVP; `inventory_movement` is append-only |
| Customers | `customer`, `customer_address`, `customer_session`, `customer_token` | Tenant-scoped shopper accounts, `unique (tenant_id, email)`. All but `customer_address` built (task 22, migration 0015); `customer_token` holds the sign-in codes. Since 0041 a customer has an email, a verified phone (`login_phone`, unique per tenant) or both |
| Commerce | `cart`, `cart_item`, `discount`, `discount_redemption`, `shipping_zone`, `shipping_rate`, `order`, `order_line`, `order_event`, `fulfillment`, `payment`, `payment_event`, `refund`, `order_counter` | `order_event` is the status history and notes log |
| Platform | `audit_log`, `notification`, `idempotency_key`, `outbox`, job queue tables | `payment_event` has `unique (provider, provider_event_id)` to make webhooks idempotent |

**Core relationships**

```mermaid
erDiagram
  ORGANIZATION ||--o{ MEMBER : has
  USER ||--o{ MEMBER : joins
  ORGANIZATION ||--|| TENANT_SETTINGS : configures
  ORGANIZATION ||--o{ TENANT_DOMAIN : serves
  ORGANIZATION ||--o{ PRODUCT : owns
  PRODUCT ||--o{ PRODUCT_VARIANT : has
  PRODUCT ||--o{ PRODUCT_OPTION : defines
  PRODUCT_OPTION ||--o{ PRODUCT_OPTION_VALUE : lists
  PRODUCT_VARIANT }o--o{ PRODUCT_OPTION_VALUE : combines
  PRODUCT ||--o{ PRODUCT_IMAGE : shows
  MEDIA_ASSET ||--o{ PRODUCT_IMAGE : used_by
  PRODUCT }o--o{ CATEGORY : in
  PRODUCT_VARIANT ||--|| INVENTORY_LEVEL : stocked_as
  PRODUCT_VARIANT ||--o{ INVENTORY_MOVEMENT : moves
  ORGANIZATION ||--o{ CUSTOMER : serves
  CUSTOMER ||--o{ CUSTOMER_ADDRESS : has
  CUSTOMER ||--o{ CART : owns
  CART ||--o{ CART_ITEM : contains
  PRODUCT_VARIANT ||--o{ CART_ITEM : references
  CUSTOMER ||--o{ ORDER : places
  ORDER ||--o{ ORDER_LINE : contains
  ORDER ||--o{ ORDER_EVENT : logs
  ORDER ||--o{ PAYMENT : paid_by
  PAYMENT ||--o{ PAYMENT_EVENT : receives
  ORDER ||--o{ FULFILLMENT : shipped_by
  ORDER ||--o{ REFUND : refunded_by
  DISCOUNT ||--o{ DISCOUNT_REDEMPTION : used_in
  ORDER ||--o{ DISCOUNT_REDEMPTION : applies
  SHIPPING_ZONE ||--o{ SHIPPING_RATE : prices
```

**Critical write paths**

1. **Place order** (one transaction, `READ COMMITTED`): check the `Idempotency-Key`; re-price the cart on the server; for each line run `update inventory_level set available = available - $qty where tenant_id = $t and variant_id = $v and available >= $qty` and abort if zero rows change; take the next number from `order_counter` with `select ... for update`; insert order, lines, `order_event`, `payment` (status `pending`), `discount_redemption`, `inventory_movement` and an `outbox` row; commit. The conditional update is what prevents overselling without table locks.
2. **Cancel or refund**: one transaction that restores stock with a matching `inventory_movement`, writes `order_event`, and for paid orders creates a `refund` record.
3. **Payment confirmation**: only a verified webhook or a staff action with `payments:confirm` moves a payment to `paid`; the storefront’s redirect page only reads status.

Indexes to create from the start: `(tenant_id, status, created_at desc)` on orders, `(tenant_id, slug)` and a trigram or full-text index on product title for search, `(tenant_id, available)` partial index for low-stock alerts, `(tenant_id, created_at)` on `audit_log`.

`audit_log.ip` (migration `0017_audit_log_ip`) holds the client address of the request that wrote the row, filled by a column default that the api supplies; it is NULL for system actions.

#### Outbox (built in Phase 1b)

`app.outbox` is the transactional outbox. Phase 1b uses it for staff auth mail; shopper sign-in codes (task 22) and order mail (task 26, migration `0026_order_mail`) add kinds to it. Migration `0006_outbox`, code in `packages/db/src/outbox.ts` (queue operations) and `apps/api/src/platform/mail` (rendering, SMTP, the delivery loop in `dist/worker.js`).

| Column | Meaning |
| --- | --- |
| `id` | UUIDv7, made by the api |
| `tenant_id` | the business for tenant mail; NULL for platform mail |
| `kind` | `verify-email`, `reset-password` (platform); `invitation`, `shopper-code` and the order mail kinds `order-placed`, `order-confirmed`, `order-shipped`, `order-tracking-updated`, `order-delivered`, `order-cancelled`, `order-payment-confirmed` (tenant). A check constraint ties each kind to one of the two |
| `payload` | `{ to, url?, code?, businessName?, order? }`. `order` is a copy of the order as it stood when the event happened (store name and contact, number, shopper name, lines, totals, payment, courier and tracking number; no street address or phone). Cleared to NULL once the row is `sent` or `dead`, so neither the address nor the one-time link stays in the table or in later backups |
| `status`, `attempts`, `next_attempt_at`, `locked_until` | `pending` → `sending` (claimed, with a lease) → `sent`, or back to `pending` with a later `next_attempt_at`, or `dead` |
| `last_error` | the last failure, with the address, link, token and any other personal data or credential removed, at most 500 characters |

**Mail that belongs to no tenant.** Staff are global users (section 7: Better Auth's tables are outside RLS), so email verification and password reset have no business to file them under. They are rows with `tenant_id` NULL in the same table. This is the one table where `tenant_id` may be NULL, and its primary key is `id` rather than `(tenant_id, id)`, because no other table references outbox rows. RLS stays enabled and forced, and the table is owned by `app_owner`; the audit query covers it like any table with a `tenant_id` column. The policies:

| Policy | Role | Allows |
| --- | --- | --- |
| `tenant_isolation` (permissive, all commands) | `app_user`, `app_worker` | rows of the transaction's tenant, as on every tenant table |
| `outbox_platform_insert` (permissive, insert) | `app_user` | inserting rows with `tenant_id` NULL, with or without a tenant set |
| `outbox_worker_select`, `outbox_worker_update` (permissive) | `app_worker` | reading and updating every row of this table |

Grants keep the rest closed: `app_user` has INSERT only, so the api cannot read, change or delete any outbox row, its own tenant's included, and cannot see platform mail at all. `app_worker` has SELECT and a column-level UPDATE on the delivery columns (`payload`, `status`, `attempts`, `next_attempt_at`, `locked_until`, `last_error`, `sent_at`), so it cannot insert or delete rows, move a row to another tenant or change its kind. This is the job table rule from section 7: the worker sees every tenant's jobs through policies on the job table only, and still sees no business table without a tenant set. No `BYPASSRLS` and no `SECURITY DEFINER` function is needed. Mail rows carry what is needed to send them, so delivery reads no other table. Order mail keeps to this: the api copies the order into the row in the transaction that changes the order (`queueOrderMail` in `apps/api/src/modules/notifications`), so the worker needs no grant on the order tables and the mail describes the order as it was at that change. A later kind that cannot carry its data must read it in `TenantDb.run` with the row's tenant.

**Delivery.** The worker claims with one statement, `UPDATE ... SET status = 'sending', attempts = attempts + 1, locked_until = now + 5 min WHERE id IN (SELECT ... ORDER BY next_attempt_at LIMIT 5 FOR UPDATE SKIP LOCKED) RETURNING ...`, which commits at once, so no transaction is open while it talks to the mail server. Several workers can run side by side; they skip each other's rows. A row whose lease ran out (its worker died) is claimed again, so delivery is at least once. The attempt count fences an outdated claim: a late result for an older attempt changes nothing. After a failure the row waits 30 s, doubling to at most 1 hour, with jitter (between half and all of the delay); after the 8th attempt, or at once when the server refuses the recipient (a 5xx reply to `RCPT TO`), it becomes `dead`. On SIGTERM the worker finishes the mail it is sending, hands the rest of its batch back without counting the attempt, and exits.

**Same transaction.** Code that causes a mail calls `enqueueOutbox` inside its own transaction, so the mail exists exactly when the change commits. Better Auth's mail hooks are the exception: Better Auth gives them no handle on its transaction, so auth mail is written in its own transaction right after Better Auth's write (see [authentication.md](../security/authentication.md), deviation 5).

**Not built yet.** Nothing purges old `sent` and `dead` rows (their payload is already gone); that will be a reviewed `app_xtenant` function or a worker DELETE policy limited to finished rows. No dashboard view of delivery status.

#### Catalog (API built in Phase 2, roadmap task 16)

Migration `0009_catalog`, schema in `packages/db/src/schema/catalog.ts`, code in `apps/api/src/modules/catalog`. Seven tenant tables, each with `(tenant_id, id)` as primary key (UUIDv7 made by the api), RLS enabled and forced, owned by `app_owner`, and SELECT/INSERT/UPDATE/DELETE granted to `app_user` only (`app_worker` has no access). Foreign keys between them are composite `(tenant_id, x_id)`, so a row cannot point at another tenant's row; `packages/db/test/catalog.test.ts` proves it directly in SQL.

| Table | Holds | Rules the database enforces |
| --- | --- | --- |
| `category` | name, slug, description, `parent_id`, `position`, `published` | `unique (tenant_id, slug)`; a parent in the same tenant, never itself. Two levels (a top-level category and its children) are enforced by the api. |
| `product` | title, slug, plain-text description, SEO title and description, `status` (`draft`, `published`, `archived`), `version`, `published_at`, `archived_at` | `unique (tenant_id, slug)` (an archived product keeps its slug); `status = 'archived'` exactly when `archived_at` is set |
| `product_option`, `product_option_value` | an axis such as Size and its values, with `position` | unique name per product and unique value per option |
| `product_variant` | `sku`, `price_amount` (bigint, minor units), `currency` (char 3), `compare_at_amount`, `position` | `unique (tenant_id, sku)` (several NULL skus allowed); price 0 to 2^53-1; compare-at above the price; currency `^[A-Z]{3}$` |
| `variant_option_value` | which value a variant has for each option | one value per option per variant; composite keys prove that the variant, the option and the value belong to the same product and option |
| `product_category` | product to category links | composite foreign keys to both sides, `on delete cascade` |

Decisions where the plan left room:

- **No stock columns.** Stock is `inventory_level` (task 18, built; see [Inventory](#inventory-api-built-in-phase-2-roadmap-task-18)). A variant has no quantity.
- **Soft delete is `status = 'archived'`** on products (as planned: "archive instead of delete"). Categories are deleted for real, which removes their `product_category` rows only, because no order refers to a category. Variants are deleted for real too, because nothing refers to them yet; once carts and orders do (tasks 20 and 21) their foreign keys must be `restrict` and variant removal must become an archive.
- **`version` is the ETag.** Every change to a product, its options, its variants or its categories raises it by one, and `If-Match` is compared inside the transaction that holds a row lock on the product.
- **Timestamps are written by the api** at millisecond precision, so keyset cursors that carry them compare exactly (PostgreSQL stores microseconds; the column default `now()` is only a backstop).
- **`product_image` (task 17, migration `0010`).** Tenant table, RLS enabled and forced, composite foreign key `(tenant_id, product_id)` with cascade. Columns: `asset_key` (32 hex characters, unique per tenant, also the public URL segment), `alt_text` (300 characters at most), `position`, `width`, `height`, `source_format` (what the upload really was) and `variants` (jsonb list of the generated `{ width, height, format, bytes }` files). The files are in storage, not in the database; deleting a product row cascades the image rows but the api removes the files, so a product's archive (the normal delete) keeps its gallery.
- **`media_asset` is not built.** The plan had a general file table that `product_image` points at. Task 17 keeps the file data on `product_image` instead: nothing else needs a shared file row yet (the logo of task 28 is one file on `tenant_settings`). A file manager screen is a Future item (features.md).
- **Not built yet:** `collection` and `collection_product` (after launch, cut list), the trigram or full-text title index. Storefront search (task 19) and the admin list filter with `ILIKE` after the tenant index; no index was added, because PostgreSQL does not use an index for a non-leakproof operator such as `ILIKE` or `@@` behind row-level security (expected behaviour, not measured here). Revisit with `EXPLAIN` on the `seed:perf` data.

#### Inventory (API built in Phase 2, roadmap task 18)

Migration `0011_inventory`, schema in `packages/db/src/schema/inventory.ts`, code in `apps/api/src/modules/inventory`. Two tenant tables with RLS enabled and forced, owned by `app_owner`. Both reference `product_variant` with the composite key `(tenant_id, variant_id)` and `on delete cascade`, so a deleted variant takes its stock and history with it (referential actions run as the table owner, which is why the ledger can stay append-only for the runtime roles). `packages/db/test/inventory.test.ts` proves isolation, the checks and the append-only grants directly in SQL.

| Table | Holds | Rules the database enforces |
| --- | --- | --- |
| `inventory_level` | `variant_id`, `available`, `updated_at`; primary key `(tenant_id, variant_id)` | `available` between 0 and 1,000,000,000 (`inventory_level_available_check`): stock can never go negative, whatever the code does. `app_user` has SELECT, INSERT, UPDATE and DELETE. A variant without a row has 0 |
| `inventory_movement` | the append-only ledger: `variant_id`, `delta`, `balance_after`, `reason`, `note`, `actor_user_id` (NULL for system changes), `reference_type` and `reference_id` (the order), `created_at` | `delta <> 0`; `balance_after` in range; `reason` in a fixed list (`received`, `recount`, `damaged`, `lost`, `returned`, `correction`, `other` chosen by staff; `order_placed`, `order_cancelled` written by orders); note 1 to 500 characters; reference type and id both set or both NULL. `app_user` has SELECT and INSERT only: no UPDATE, no DELETE |

How a change is applied (one SQL statement that reads and writes the level together, so concurrent changes queue on the row lock and none is lost):

- **Decrease** (`delta < 0`): `update inventory_level set available = available + $delta where variant_id = $v and available >= -$delta returning available`. No row back means not enough stock; nothing is written.
- **Increase** (`delta > 0`): `insert ... on conflict (tenant_id, variant_id) do update set available = inventory_level.available + $delta returning available`, which also creates the level of a variant that was never stocked.
- **Set to a counted quantity** (admin only): inserts a 0 level if missing, locks the row (`for update`), computes the delta from the locked value, then applies it as above.
- Each applied change inserts its `inventory_movement` row in the same transaction; the admin adjustment also adds an `audit_log` row.

Decisions where the plan left room:

- **No `stock_location` table yet.** The plan lists it ("one default location in MVP"). With a single location it would be a constant join, so stock is per variant and a location column is added when a second location is real.
- **No reservation column.** `decrement` at order placement is the reservation (database.md, "Place order": the conditional update inside the order transaction); `restock` returns it on cancel. A separate `reserved` count only makes sense for carts that hold stock, which the plan does not do.
- **Lazy rows.** Creating a variant does not create an `inventory_level`; the catalog module stays unaware of inventory. A missing row reads as 0.
- **Ledger rows follow their variant.** Variants are deleted for real today (see the catalog section), and then their history goes too. When orders reference variants (task 21), variant removal becomes an archive and history stays.
- **Not built yet:** low-stock alerts (the partial index `inventory_level_low_idx` on `available <= 10` is in place for them), stock locations, bulk import of counts, and any dashboard screen.

#### Cart (API built in Phase 2, roadmap task 20)

Migration `0013_cart`, schema in `packages/db/src/schema/cart.ts`, code in `apps/api/src/modules/cart`. Two tenant tables with RLS enabled and forced, `app_user` read/write. `packages/db/test/cart.test.ts` proves isolation and the foreign key behaviour in SQL.

| Table | Holds | Rules the database enforces |
| --- | --- | --- |
| `cart` | `token_hash` (SHA-256 of the cookie token), `customer_id` (NULL for guests), `expires_at` | `unique (tenant_id, token_hash)`; the hash is 64 hex characters |
| `cart_item` | `cart_id`, `variant_id`, `quantity`, plus `product_title` and `variant_label` as they were when added | one line per variant per cart; quantity 1 to 999; composite keys to `cart` (cascade) and to `product_variant` (`on delete set null (variant_id)`) |

Decisions where the plan left room:

- **No prices in the cart.** Every response reads price, stock and publication state from the catalog and inventory.
- **Variant deletion does not block on carts.** The catalog section above expected `restrict` and an archive for variants referenced by carts. A guest's cart should not stop staff from deleting a variant, so the line keeps its row, loses `variant_id` and is shown as unavailable. Order lines (task 21) still need their own rule.
- **The `set null (variant_id)` column list is hand-edited into the migration:** drizzle-kit writes plain `set null`, which would also null `tenant_id`.
- **`customer_id` has no foreign key yet.** Task 22 adds the `customer` table, the composite key and the merge of a guest cart on sign-in.
- **Expiry:** 30 days after the last change. Expired carts are treated as missing; creating a new cart also deletes up to 100 expired carts of that store. There is no scheduled purge.

#### Discounts (API built in Phase 2, roadmap task 29)

Migration `0016_discounts`, schema in `packages/db/src/schema/discounts.ts`. Two tenant tables with RLS enabled and forced, owned by `app_owner`, primary key `(tenant_id, id)`; `app_worker` has no grants. `packages/db/test/discounts.test.ts` proves isolation, the checks and the grants in SQL.

| Table | Holds | Rules the database enforces |
| --- | --- | --- |
| `discount` | `code`, `type` (`percent`, `fixed`), `percent_off` or `amount_off`, `currency`, `min_order_amount`, `starts_at`, `ends_at`, `usage_limit`, `used_count`, `active` | `unique (tenant_id, code)`; exactly the value that matches the type; end after start; `used_count` never above `usage_limit`. `app_user` has SELECT, INSERT, UPDATE, DELETE |
| `discount_redemption` | `discount_id`, `order_id`, `code` and `amount` as applied, `currency`, `created_at` | composite foreign key to `discount` (no cascade, so a used code cannot be deleted); `unique (tenant_id, order_id)`: one code per order. `app_user` has SELECT and INSERT only |

Redemption locks the `discount` row (`select ... for update`), evaluates again, raises `used_count` and inserts the redemption, all in the caller's order transaction, so concurrent orders cannot pass the limit and a rolled-back order gives its use back.

Not built yet: `order_id` has no foreign key until task 21 creates `order`; a cancelled order gives its use back (task 23, the redemption row stays); no per-customer limit (not planned).

#### Search (migration 0043)

| Table | Holds |
| --- | --- |
| `search_synonym` | A group of words that mean the same (`terms`). |
| `search_term` | `(day, term)` with `searches` and `zero_results`. Nothing about who searched. |

Both are tenant tables with forced row-level security. The migration also installs `pg_trgm` (a trusted extension, so `app_owner` can) in schema `app`, and adds the generated column `product.search_vector`, which is not in the Drizzle schema.

#### Recommendations (migration 0031)

| Table | Holds |
| --- | --- |
| `shopper_profile` | One row per guest browser (`token_hash`) or customer (`customer_id`), never both. `interests` is the decayed scores as JSON, `version` goes up when they change. |
| `shopper_event` | What happened. The sender makes the id, so a repeat is ignored. Deleted with its profile, and after 90 days. |
| `product_signal` | Trend and sales per product, rewritten by the worker. |
| `product_pair` | Products bought in the same orders, both directions, at most 20 per product. Rewritten by the worker. |

All four are tenant tables with forced row-level security. `app_user` cannot change an event except to move it to another profile. `app_worker` has column grants on `order`, `order_line`, `product_variant` and `shopper_profile` that leave out everything about the person. What the rows are for is in [recommendations.md](recommendations.md).

#### Issue 1: Drizzle 1.0 RC or stable

Use stable Drizzle: pin `drizzle-orm` 0.45.4 and `drizzle-kit` 0.31.11 exactly, and move to 1.0 as one planned task after 1.0 is final. Everything our schema needs works on 0.45.4, including RLS policies in migrations; I checked it against a real PostgreSQL database.

**Problem.** The first draft pinned 1.0.0-rc.6. A release candidate should be frozen, but this one is not: rc.6 (20 Nov 2026) still changed how values are decoded, the migration snapshot format and how the PostgreSQL driver is packaged. Drizzle’s roadmap lists four open items before 1.0, including down migrations and changes to `migrate`, and gives no date. Pinning the RC means taking breaking changes in the database layer, which is where tenant isolation lives.

**Recommendation.**

- Pin `drizzle-orm@0.45.4` and `drizzle-kit@0.31.11` with no caret, on the `pg` (node-postgres) 8.x driver.
- Write repositories with the core query builder: select, insert, update, delete and transactions. Skip relational queries (`relations()` with `db.query`) in Phase 1, because 1.0 removes that API and lists no breaking change for the core builder.
- Turn on RLS with `.enableRLS()` and write policies with `pgPolicy` and `pgRole('app_user').existing()`. 1.0 deprecates `.enableRLS()` but still accepts it.
- Upgrade after 1.0 is final and has a first patch release: run `drizzle-kit up` to convert the migrations folder, then `drizzle-kit check`, swap `.enableRLS()` for `pgTable.withRLS(...)`, replay every migration on an empty database in CI and rerun the RLS tests. Without relational queries I estimate one to two days.

|  | 0.45.4 (stable) | 1.0.0-rc.6 |
| --- | --- | --- |
| npm tag | `latest`; patches on 21 Sep and 8 Oct 2026 | `rc`; breaking changes in rc.5 (21 Oct) and rc.6 (20 Nov) |
| RLS in migrations | `.enableRLS()`, `pgPolicy`, `pgRole`; tested below | `pgTable.withRLS()`, same `pgPolicy` and `pgRole` |
| Relational queries | v1 API, removed in 1.0 | v2 API (`defineRelations()`) |
| Migrations | one journal file; applies migrations newer than the last one applied | one folder per migration; applies any missing migration; rollbacks still on the roadmap |
| Cost later | one upgrade task, about 1 to 2 days | none for 1.0, but each RC can break the build |

**Trade-offs.**

- We pay for one migration later instead of none. Staying on the core builder keeps it small.
- We give up what only 1.0 has: relational queries v2, validators built into `drizzle-orm`, and a migrator that also applies older migrations merged from other branches. The MVP needs none of them, and `drizzle-zod` still works on 0.45.
- Fixes to 0.x may slow down once 1.0 ships. If 1.0 is final before Phase 1 ends, upgrade then instead of carrying 0.x into Phase 2.
- `npm audit` reports four moderate warnings for `drizzle-kit` 0.31.11, all from an old `esbuild` dev-server advisory. `drizzle-kit` runs only on developer machines and in CI, not in the API image.

**Evidence.**

- Versions and dates come from the npm registry, read with `npm view` on 17 Dec 2026: `drizzle-orm` 0.45.4 (8 Oct 2026) and `drizzle-kit` 0.31.11 (21 Sep 2026) carry the `latest` tag; 1.0.0-rc.6 (20 Nov 2026) carries `rc`. The first RC came out on 30 Apr 2026.
- Spike on 17 Dec 2026, throwaway, on local PostgreSQL 16 with `uuidv7()` stubbed (it is built in from PostgreSQL 18). The schema had a tenant table, customer and order tables with composite primary keys `(tenant_id, id)`, a composite foreign key, an enum and a `bigint` money column. `drizzle-kit generate` wrote `ENABLE ROW LEVEL SECURITY`, `CREATE POLICY … AS RESTRICTIVE … TO "app_user"` and the composite foreign key, and wrote a later policy change as `ALTER POLICY`.
- In the same spike, the migrator ran as `app_owner`. As `app_user`, inside a transaction that called `set_config('app.tenant_id', …, true)`, tenant A saw only its own order through both the core builder and a relational query, tenant B saw only its own, and an insert for the other tenant was rejected by the restrictive policy. The generated SQL also had a permissive policy for app\_user, which is required: a restrictive policy alone hides every row (Issue 2, test 1a). A plain query on the same pooled connection after the transaction returned no rows.
- One finding for the RLS policy in section 7: once a transaction that set `app.tenant_id` ends, the setting reads as an empty string on that connection, not as NULL. The original policy, `current_setting('app.tenant_id', true)::uuid`, then failed with “invalid input syntax for type uuid” instead of returning no rows. `nullif(current_setting('app.tenant_id', true), '')::uuid` fixed it and still returns no rows.
- Pages read on 17 Dec 2026: [upgrading to v1](https://orm.drizzle.team/docs/upgrade-v1), [v0 to v1 changes](https://orm.drizzle.team/docs/v0-v1-changes), [rc.6 release notes](https://orm.drizzle.team/docs/latest-releases/drizzle-orm-v1rc6), [roadmap](https://orm.drizzle.team/roadmap), [row-level security](https://orm.drizzle.team/docs/rls).

### Customer support (migration 0047)

`support_ticket`, `support_message`, `support_setting`, `support_presence`, `product_question` and `faq_entry`, all tenant tables under forced RLS.

- A live chat is a ticket of channel `chat`, so an unanswered chat is already in the inbox. Messages carry a per-ticket `seq`, handed out with the ticket row locked; the storefront polls with `?after=<seq>` (every 4 s for a chat). No new service.
- Chat is offered only while `support_setting.chat_enabled` and a `support_presence` heartbeat of a current staff member is younger than 60 s.
- Migration 0048 adds `support_ticket.email_verified_at`, `verify_code_hash`, `verify_expires_at` and `verify_attempts`. A guest's live chat starts unverified: a six-digit code (HMAC-hashed, 15 minutes, five tries) is mailed to the address, and until it is sent back the token holder is shown only their own messages, staff replies are not mailed, and the chat is on no shopper account (`theirs()` in `shopper-tickets.service.ts` requires the form channel or a verified address). Tickets of a signed-in shopper are verified at creation. Staff see an unproven sender as "Unverified sender".
- A ticket link's token is an HMAC (with `BETTER_AUTH_SECRET`) of the ticket's random salt: it can be mailed again, and the database alone does not open a ticket.
- Mail to a shopper never repeats what they typed, so the contact form cannot be used to mail text to a stranger.
- The worker deletes `rate_limit` rows older than two days (grant: `SELECT`, `DELETE`).
