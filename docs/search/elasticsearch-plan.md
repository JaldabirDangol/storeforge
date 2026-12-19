# Elasticsearch search and filtering: findings and plan

Status: **proposal, awaiting approval** (19 December 2026). No code has been written for it.

## 1. What exists today

- **Stack:** Bun monorepo; NestJS api and a separate worker process; TanStack Start web; PostgreSQL 18 with Drizzle and row-level security per store; Docker Compose with Caddy. No Redis or search service.
- **Search:** `GET /api/v1/store/search?q=` matches up to 8 words with `ILIKE` on product **title only**; sorts by newest, price, title; cursor pagination. No trigram or full-text index.
- **Filters:** category pages only: price, in stock, options (`option=Size:M`). Options must match on one variant. Facets have no counts and ignore selections.
- **Catalog:** product (title, slug, description, status, publishedAt) → variants (SKU, price, compareAt, currency) → option values. Categories two levels deep, many per product. Stock per variant in `inventory_level`.
- **Sync hooks:** every write goes through PostgreSQL. Triggers already bump `catalog_revision` for catalog tables (not stock). The worker delivers a mail outbox with leases and retries.
- **Auth:** public store routes resolve the store from the host; staff routes use permissions. Rate limits are PostgreSQL counters.
- **UI:** `@storeforge/ui`, a filter sidebar, mobile bottom sheet, sort select and "Load more" already exist.
- **Dev data:** 262 published products, no orders.

### What the data cannot support

| Requested | State | Plan |
| --- | --- | --- |
| Brand filter, search, boost | No brand field | Decision 1 |
| Specs such as RAM, processor, material, style | Only variant options exist; a spec that does not create variants has nowhere to live | Decision 1 |
| Rating, review count, "highest rated" | No reviews (planned after launch) | Leave out |
| Featured | No flag | Leave out, or add a boolean with brand |
| Popularity | No view or click tracking | Leave out |
| Best selling | `order_line` has variant ids | Derive units sold, cancelled orders excluded |
| Discount, new arrivals, availability, price, category, options | Supported | Build |

## 2. Architecture

PostgreSQL stays the source of truth. A new `search` module in the api owns queries; the worker owns indexing. Official `@elastic/elasticsearch` client, one instance per process, with request timeouts (800 ms search, 300 ms suggest) and a circuit breaker. A `SEARCH_ENGINE=postgres|elasticsearch` setting keeps small installs unchanged.

Search returns **product ids and facet counts** from Elasticsearch; cards are then built by the existing `cards()` code from PostgreSQL. Shown price and stock are therefore always current, and unpublished products are dropped. Filter membership and counts can lag by a few seconds.

## 3. Index design

One shared index `products_v{n}` behind aliases `products_read` and `products_write`; every document and query carries `tenantId`, used for routing. `dynamic: strict`.

| Field | Mapping |
| --- | --- |
| tenantId, productId, slug | keyword |
| title | text (stemmed), with `.exact` keyword (lowercase), `.suggest` search_as_you_type |
| description | text, first 2,000 characters |
| categoryIds (including parents) | keyword |
| categoryNames | text |
| publishedAt | date |
| priceMin, priceMax | long (paisa) |
| discountPct | integer (largest across variants) |
| unitsSold | integer |
| variants | **nested** |
| variants.sku | keyword, lowercase normalizer |
| variants.price, discountPct | long, integer |
| variants.inStock | boolean |
| variants.options | keyword array, `"colour:red"` |

Images are not indexed. Nested variants stop "Red" from one variant and "size M" from another matching together: all variant conditions go in **one** nested clause.

Analyzers: standard tokenizer, lowercase, ASCII folding, English stemmer; synonyms at search time so they change without reindexing. Devanagari text is matched but not stemmed.

## 4. Relevance

A `bool` query where each word must match somewhere, scored by: exact title (×10), title phrase (×6), title (×4), SKU exact (×8), category name (×2), option value (×2), description (×1). Fuzziness `AUTO` with a 1-character prefix, never on SKU, scored below exact hits. In-stock and units sold add a small capped `function_score` so they cannot outrank a much better text match. With brand added: brand ×5.

## 5. Filters and facets

- All exact conditions in filter context. Values in one group are OR; groups are AND.
- **Disjunctive facets:** hits use `post_filter`; each selected group gets its own aggregation applying every other filter but its own. Variant conditions inside those aggregations stay in one nested clause.
- Counts are **products**, not variants (`reverse_nested`).
- Option groups come from the data in the current result set; nothing per category is hard-coded. Empty groups are hidden.
- Price presets are computed from the result set; discount buckets are 10, 25, 50 % and more.
- Option names are compared case-insensitively. "Color" and "Colour" stay separate.

**Sorting:** relevance (default with a query), newest, price both ways, best selling (when sales exist), biggest discount. Every sort ends with `productId`.

## 6. Synchronization and recovery

1. Triggers on product, variant, option, category link, category, `inventory_level` and `order_line` insert `(tenant, product, sequence)` into `search_job` **in the same transaction**, so no change can be lost, including seeds and cascades. A category rename enqueues its products.
2. The worker claims jobs with `FOR UPDATE SKIP LOCKED`, sets the tenant, rebuilds the whole document and bulk-writes it. Draft, archived or missing products are deleted from the index. Repeats are harmless.
3. Writes use the job sequence as an external version, so an older write cannot replace a newer one.
4. Failures retry with exponential backoff; after 10 attempts the job is marked dead, logged and counted in the health output. Each bulk item's error is checked.
5. **Rebuild and migration** (CLI command): create `v{n+1}`, point live writes at both, backfill in batches, compare counts per store, switch the read alias atomically, keep the old index until confirmed.
6. **Lost index:** rebuild from PostgreSQL. No Elasticsearch backup is needed.

The worker needs new read grants and its limit is 5 database connections; indexing will use one.

## 7. API

Extend existing routes; no parallel set.

- `GET /api/v1/store/search`: `q, category, minPrice, maxPrice, inStock, option[], minDiscount, newWithinDays, sort, cursor, limit`. Response adds `facets` with counts, so there is no second filters request.
- `GET /api/v1/store/categories/{slug}`: same filters and facets, existing fields kept.
- `GET /api/v1/store/search/suggestions?q=`: up to 5 products, 3 categories.
- `GET /api/v1/store/search/popular`: most frequent queries with results, only above a minimum count.

Zod contracts in `packages/contracts`, OpenAPI and client regenerated. Cursors keep the existing codec, carrying `search_after` values. Old parameters keep working.

## 8. Frontend

Reuse `listing-view.tsx`, `listing.ts` (state in the URL), the Sheet and the product grid. Add counts, removable chips, clear all, skeletons, and error and empty states. New: a combobox in the header (ARIA pattern, arrows, Enter, Escape, 150 ms debounce, abort old requests, highlighted match, thumbnail and price, recent searches in `localStorage`). Works without JavaScript as it does now.

The Stitch homepage has its own header and search field; it needs connecting to the same combobox.

## 9. Security

Elasticsearch on the internal network only, authentication on, separate read (api) and write (worker) credentials from environment variables. The query builder accepts typed values only, never DSL or `query_string`, and always adds the store filter; cross-store tests prove it. `q` at most 100 characters, limit 48, filter values 20. Per-address rate limits on search and suggestions. Popular-search logging stores normalised text and a count, with no visitor identity, and drops strings that look like emails or phone numbers. Reindexing is CLI only.

**Downtime:** timeouts or an open breaker fall back to today's PostgreSQL search. Results still appear; typo tolerance, facet counts and suggestions are reduced.

## 10. Performance

Targets: suggestions p95 < 150 ms, search p95 < 300 ms. To be measured, not assumed: extend `tests/load` with search and suggest mixes on the 10,000 product dataset, on the target VPS size. Record Elasticsearch `took`, api time, PostgreSQL hydrate time and heap. Cache facet results per store for a few seconds only if measurements call for it. Cursor pagination only, no deep `from`.

## 11. Testing

- Unit: query builder, facet parsing, parameter validation.
- Integration with a real Elasticsearch container in CI: exact, partial, typo, multi-word, category, SKU, synonyms, plurals, combined filters, cross-variant false matches, facet counts, every sort, pagination, empty results, cross-store isolation.
- Sync: create, update, delete, stock and price change, out-of-order writes, Elasticsearch down then recovery, partial bulk failure, alias switch during writes.
- Browser: combobox keyboard use, filters on phone, fallback.

## 12. Cost and operations

- **Memory is the main cost.** Elasticsearch needs about 2 GB (1 GB heap). The documented 2 vCPU, 4 GB server would be tight; plan for 8 GB, or a separate or managed node. Provider prices not checked.
- Single node: no replica, so downtime means fallback mode. The index is rebuildable.
- Licence: Elasticsearch offers AGPLv3, SSPL and Elastic licence options; review before selling installs that bundle it.
- Ongoing: version upgrades, disk watermarks, job backlog and heap monitoring.
- This departs from the earlier "one less service on a customer VPS" decision. PostgreSQL `pg_trgm` and full-text search would cover typo tolerance and facets at this catalog size with no new service. Elasticsearch is planned here as requested, and optional per install.

## Steps after approval

1. Container, client, mapping, settings, rebuild command.
2. `search_job`, triggers, worker sync.
3. Search, facets and sorting api, with fallback.
4. Listing UI.
5. Suggestions and popular searches.
6. Load test, security tests, docs.

## Decisions needed

1. **Brand and specs:** add a brand field and per-product attributes (schema and product form work) or launch without them? Recommended: add them.
2. **Server size:** accept 8 GB for installs with Elasticsearch?
3. **Timing:** before or after the Phase 3 pilot? Recommended: after.
