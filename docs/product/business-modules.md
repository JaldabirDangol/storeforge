# Business modules

This document explains how new business types, such as a restaurant, an appointment-based service or a wholesale shop, will be added to the platform as modules next to e-commerce. It sets the registration interface every module implements, what a module may and may not touch, how a module is switched on or off for one business, and the rule that the initial version has no arbitrary plugin system. It follows the owner's master specification ([../specs/01-master-specification.md](../specs/01-master-specification.md), §2 product vision and §9 customization and extensibility) and the owner's blueprint cautions ([../specs/02-blueprint-structure-and-priorities.md](../specs/02-blueprint-structure-and-priorities.md)), and builds on the approved module architecture in [../architecture/modules.md](../architecture/modules.md) and the Phase 0 proposal ([../_source/phase0-architecture-proposal.md](../_source/phase0-architecture-proposal.md)). Status: **planned, not built yet**. The registry, the `tenant_module` toggle and the CI dependency check are built in Phase 1b; the first non-commerce module comes after launch (roadmap Phase 4, "new industries"), after its own design review.

## Why modules

The owner's goal is a business platform that starts with e-commerce and later serves other kinds of business without a rewrite. The approved design does this with a modular monolith: one NestJS API split into modules with explicit public services, all sharing one platform layer (config, database, tenancy, auth, access, audit, jobs, storage, mail, http). E-commerce itself is a set of twelve modules: settings, catalog, inventory, customers, cart, checkout, orders, payments, shipping, discounts, notifications and analytics. A new business type is more modules at the same level, not a fork and not a separate service. This follows spec §2: "Do not create completely separate applications for each business type. Build reusable capabilities that can be enabled, disabled or configured."

The blueprint's first caution sets the limit: "Don't build a generic plugin system too early. A configurable modular monolith is enough initially. Build actual modules first." So the registry below is kept as small as the commerce modules need. A field is added to `ModuleDefinition` only when a real module needs it, not in anticipation of modules that do not exist yet. The third caution ("Don't overbuild the first version") is why no non-commerce module is built before launch.

### The spec's four layers

Spec §2 asks the platform to keep four things separate. In this repo they are:

| Spec §2 layer | Where it lives |
| --- | --- |
| 1. Core platform functionality | The platform layer inside `apps/api` (config, db, tenancy, auth, access, audit, jobs, storage, mail, http) and the shared packages (`packages/db`, `packages/contracts`, `packages/ui` and so on). It knows nothing about commerce. |
| 2. Business-specific modules | The twelve commerce modules in `apps/api`, and later modules such as a restaurant module, each registered with a `ModuleDefinition`. |
| 3. User-facing applications | `apps/web` (dashboard and storefront, on separate hosts) and, after launch, `apps/mobile`. They call the API and hold no business rules. |
| 4. Infrastructure and deployment | `infrastructure/` (Dockerfiles, Compose, Caddy, backup and restore scripts). |

See [../architecture/folder-structure.md](../architecture/folder-structure.md) for the full layout.

### The spec's business types

Spec §2 names e-commerce as the first business type and lists possible future ones. Not every type needs its own module:

| Business type (spec §2) | How it is served | When |
| --- | --- | --- |
| E-commerce | The twelve commerce modules. | MVP |
| Retail, electronics stores, fashion stores | Configuration of the commerce modules (categories, options and variants, branding), not new modules. Electronics stores will want descriptive product attributes that do not make variants, which are not designed yet (see the scheduling list in [features.md](./features.md#spec-items-that-need-a-scheduling-decision)). In-store point of sale for retail is not designed. | MVP for online selling |
| Restaurants | A restaurant module (menus, tables, restaurant orders). | After launch, after its own design review |
| Service businesses, appointment-based businesses | An appointments module (services, staff schedules, bookings). | After launch, after its own design review |
| Wholesale businesses | A wholesale module (price lists, B2B accounts, quotes). | After launch, after its own design review |

Spec §9 sets the test for the module design: "A future restaurant module should be able to introduce menus, tables and restaurant orders without modifying unrelated e-commerce logic." The rules under "What a module may touch" and "What a module may not touch" exist to meet that test.

## Where modules sit

```mermaid
flowchart TB
  subgraph future["Future business modules (after launch, examples only)"]
    restaurant["restaurant<br/>menus, tables, restaurant-orders"]
    appointments["appointments<br/>services, staff schedules, bookings"]
    wholesale["wholesale<br/>price lists, B2B accounts, quotes"]
  end
  subgraph commerce["Commerce modules (MVP)"]
    catalog["catalog"]
    payments["payments"]
    customers["customers"]
    orders["orders"]
    other["inventory, cart, checkout, shipping,<br/>discounts, notifications, analytics, settings"]
  end
  platform["Platform layer<br/>config · db · tenancy · auth · access · audit · jobs · storage · mail · http"]
  restaurant --> catalog
  restaurant --> payments
  appointments --> customers
  appointments --> payments
  wholesale --> catalog
  wholesale --> orders
  future --> platform
  commerce --> platform
```

The arrows are illustrations. Each real module's dependencies are settled in its design review. The modules named under "future" are examples from the Phase 0 proposal and from the owner's list of business types, not commitments.

## The registration interface

Every module, commerce modules included, registers itself with a `ModuleDefinition`. The registry is built at compile time from a static list in `apps/api`; nothing is discovered or loaded at run time.

```ts
// sketch of the contract, not final code
export interface ModuleDefinition {
  /** Stable key, kebab-case, never reused: 'catalog', 'restaurant', 'appointments'. */
  key: string;

  /** Human name and one-line description shown on the business's Modules settings screen. */
  name: string;
  description: string;

  /** Other modules this one needs switched on. Enabling it fails if they are off. */
  requires: string[];

  /** Permissions this module declares, all prefixed with its own resources: 'tables:read', 'bookings:write'. */
  permissions: PermissionDeclaration[];

  /** Which built-in roles get which of these permissions by default. */
  defaultRoleGrants: Partial<Record<'owner' | 'admin' | 'manager' | 'staff', string[]>>;

  /** Dashboard navigation entries, each tied to a permission. */
  navigation: NavigationEntry[];

  /** Zod schema for this module's per-business settings, stored in tenant_module.settings. */
  settingsSchema: ZodSchema;

  /** Outbox event types this module emits and subscribes to. */
  emits: string[];
  subscribes: Record<string, JobHandlerRef>;

  /** True for modules every business has and cannot switch off (the commerce core in the MVP). */
  alwaysOn?: boolean;
}
```

What each part is for:

| Part | Used by | Rule |
| --- | --- | --- |
| `key` | `tenant_module`, route guard, navigation | Unique, never renamed or reused after release. |
| `requires` | Enable check | A restaurant module that needs catalog and payments cannot be switched on without them. Cycles fail at start-up. |
| `permissions` | Access layer, role editor, API keys | Strings `resource:action`. A module may declare only resources it owns; two modules may not declare the same resource. A registry test fails CI on a clash. |
| `defaultRoleGrants` | Built-in roles | Owner always gets everything. A module cannot grant itself to roles beyond these defaults, and cannot touch `team:manage`, `billing:manage` or `settings:manage`. |
| `navigation` | Dashboard shell | Each entry shows only when the module is on for the business and the member holds its permission. The API still checks; hiding is for convenience. |
| `settingsSchema` | Settings module | Validated on save. Stored as typed JSON per business, never as free-form config. |
| `emits` / `subscribes` | Outbox and worker | Side effects in other modules happen only through outbox events, the same way orders tells notifications and analytics. |

Each module also exposes exactly one public service facade (`*.service.ts`) for other modules to call, and its own routes under `/api/v1/admin/<resource>` and, if it has a shopper side, `/api/v1/store/<resource>`, following [../api/conventions.md](../api/conventions.md). Its request and response schemas live in `packages/contracts`, so the OpenAPI document and typed client cover it automatically.

## What a module may touch

- **Its own tables**, created by its own migrations in `packages/db`. Every table carries `tenant_id`, composite keys and foreign keys on `(tenant_id, id)`, and RLS enabled and forced with the standard permissive policy. The CI audit query applies to module tables like any other. See [../architecture/multi-tenancy.md](../architecture/multi-tenancy.md).
- **The platform layer**: `TenantDb` for data access inside the request's tenant transaction, the auth and access guards, audit, jobs, storage, mail and http helpers.
- **The public service facades of modules listed in `requires`**, and only those. A restaurant module asks catalog for a menu item's price through catalog's facade; it never queries `product` itself.
- **Outbox events** it declares in `emits`, and handlers for events it lists in `subscribes`.
- **Its own UI** under `apps/web/src/features/<module>/` and routes under the dashboard (and storefront, if it has one), built from `packages/ui` components and design tokens.
- **Its own per-business settings**, validated by its `settingsSchema`.

## What a module may not touch

- **Another module's tables or internals.** No SQL against tables it does not own, no imports beyond another module's public facade. The dependency check (dependency-cruiser or ESLint boundaries) fails CI on cycles and deep imports.
- **The raw database client, BYPASSRLS or session-level settings.** Modules get `TenantDb` only. `SET` and `set_config(..., false)` are banned by lint, as for every module. Work that spans tenants goes through a reviewed `SECURITY DEFINER` function owned by `app_xtenant`, added in the platform layer, never inside a module.
- **Auth and identity.** Modules do not create sign-in flows, sessions or cookies. Staff come from the auth layer (Better Auth behind our wrapper); shoppers come from the customers module. A module that needs a new kind of person (for example a restaurant's delivery rider) raises that in its design review; it does not add its own login.
- **Platform permissions and roles.** A module cannot declare, grant or check `team:manage`, `billing:manage` or `settings:manage`, and cannot change another module's permissions.
- **Money rules.** Prices stay integer minor units with a currency code. Only the payments module moves a payment's status, and only through a verified webhook or a staff action with `payments:confirm`. A module that takes money does it by calling payments, never by writing payment rows.
- **Checkout's role as the only orchestrator of a commerce sale.** A module with its own sale flow (a restaurant order, a booking deposit) gets its own orchestrating service in its design review; it does not call into checkout or change it.
- **Global settings and other businesses.** A module reads and writes only the current tenant's rows. It does not see which other modules another business has switched on.
- **Security headers, CSP, cookies and Caddy configuration.** These belong to the platform and deployment layers.

## Per-business feature toggles

Module state for each business lives in `tenant_module` (one of the business settings tables in [../architecture/database.md](../architecture/database.md)):

| Column | Meaning |
| --- | --- |
| `tenant_id` | The business. Under RLS like every tenant table. |
| `module_key` | A `ModuleDefinition.key`. Unique per tenant. |
| `enabled` | On or off for this business. |
| `settings` | The module's per-business settings, validated by its `settingsSchema`. |
| `enabled_at`, `enabled_by`, `updated_at` | Who switched it and when; each change also writes an `audit_log` row. |

How the toggle is enforced:

1. **API.** A module guard runs after the tenant is resolved and before the permission guard. If the route's module is off for this business, the request gets 404 (not 403), the same way a foreign row is hidden, so a disabled module does not reveal itself.
2. **Dashboard.** Navigation entries and screens for a disabled module are not rendered.
3. **Worker.** Event handlers check that the module is on for the job's tenant before doing work, so a business that switched a module off stops receiving its side effects.
4. **Data.** Switching a module off hides it; it never deletes its data. Deleting a module's data for a business is a separate, explicit, audited owner action, designed with the module.
5. **Who can switch.** Only members with `settings:manage` (owner and admin by default) on the business's Modules settings screen. In a single-store install the owner decides; in hosted mode a plan may limit which modules can be switched on, decided with SaaS billing after launch.
6. **Dependencies.** Turning a module on fails if a module in its `requires` list is off; turning a module off fails while another enabled module requires it, and the error names that module.

In the MVP only commerce modules exist, all marked `alwaysOn`. The table, guard and registry are still built in Phase 1b so that the first new module does not need platform changes (checked at release under "Other release checks from the spec" in [acceptance-criteria.md](./acceptance-criteria.md#other-release-checks-from-the-spec)).

Small feature switches inside a module (for example "allow cash on delivery") are that module's settings in `settingsSchema`, not separate modules.

## No arbitrary plugin system in the initial version

Spec §9: "Do not implement an unrestricted dynamic code execution or arbitrary plugin system in the initial version." The platform therefore does not load third-party or store-owner code:

- Every module is first-party code in this repository, reviewed, tested and released with the platform. There is no plugin upload, no module marketplace, no `require()` of a path from the database, and no dynamic import chosen at run time.
- Store owners cannot add scripts, server code or custom CSS to their store. The strict CSP with nonces depends on that.
- A business type is added by adding a module to the codebase, which ships in the next release and is then switched on per business.

Why: every module runs inside the same API process, with the same database role and the same secrets. Code we did not review could read every tenant's data in hosted mode, bypass the permission guard, or break the RLS assumptions the isolation tests rely on. One developer cannot review, sandbox and support third-party code, and Nepali store owners are better served by modules that work than by an extension store.

Integrations with outside systems go through the public API instead: `/api/v1/integrations/*` on the token-only API host, with an API key scoped to one business and a permission list, and later outgoing webhooks. Both are after launch; see section 5 of [features.md](./features.md).

**Later.** The blueprint says to "only introduce a third-party plugin SDK when there is a real need". No such need exists today, and no SDK is planned in any roadmap phase. If one is proposed, it starts with its own design and security review that answers how outside code is isolated from other tenants' data, the database role and the secrets above, how it is reviewed and updated, and who supports it. Until then, the public API is the answer for outside systems.

## Adding a new business module

1. **Design review.** A short written proposal in `docs/decisions/`: the business type, the tables, the `ModuleDefinition` (permissions, navigation, settings, events), which existing modules it requires, any new sale or payment flow, and what it cuts. The owner approves it before code starts.
2. **Schema.** Migrations with `tenant_id`, composite keys, RLS enabled and forced, the permissive policy, and cross-tenant tests for every new table.
3. **Module code.** Public facade, controllers with `@RequirePermission`, Zod contracts, outbox handlers.
4. **UI.** Dashboard screens from `packages/ui`, with axe and screenshot checks; storefront pages if the module has a shopper side.
5. **Tests.** Unit, integration, cross-tenant and module-toggle tests (routes return 404 when off), plus at least one E2E journey. The dependency check and RLS audit stay green.
6. **Docs.** Add its rows to [features.md](./features.md), its permissions to [../security/authentication.md](../security/authentication.md), and any new threats to [../security/threat-model.md](../security/threat-model.md).

## Examples (illustrative, not designed)

| Business type | Likely tables | Likely requires | Open questions for its design review |
| --- | --- | --- | --- |
| Restaurant | `menu`, `menu_item_link`, `dining_table`, `restaurant_order`, `kitchen_ticket` | catalog, payments, customers | Dine-in versus delivery; kitchen screen; split bills; whether menu items are catalog products. |
| Appointments | `service`, `staff_schedule`, `booking`, `booking_reminder` | customers, payments, notifications | Time zones and Bikram Sambat display; deposits; no-show rules; whether staff schedules use staff accounts. |
| Wholesale | `price_list`, `price_list_item`, `b2b_account`, `quote` | catalog, customers, orders, payments | Credit terms; minimum order quantities; tax invoices; how quotes become orders without going through retail checkout. |

These are starting points for the review, nothing more. None of them is scheduled in a phase yet beyond roadmap Phase 4's "new industries" line.
