# Screens

This file lists every storefront and dashboard screen the platform needs, with its layout concept and the roadmap phase that builds it. It also sets the identity rules that keep the storefront and the dashboard apart, the owner's design quality rules, and the visual review process every screen goes through before it counts as done. The design decisions behind it are in [design-system.md](design-system.md) (approved 17 December 2026); tokens are in [tokens.md](tokens.md) and components in [components.md](components.md). Anything this file adds beyond the approved documents is marked **proposed**.

**Status: partly built.** The dashboard shell, sign-in pages and storefront shell exist (Phase 1b), and so do the products and categories screens (see [Built so far](#built-so-far-products-and-categories-roadmap-task-16)) and the images, stock and settings screens (see [Built so far](#built-so-far-images-stock-and-settings-roadmap-tasks-17-18-and-28)); the other screens are not built. Three screens have static mockups: the dashboard overview, the orders list and the storefront product page ([research-and-mockups.md](research-and-mockups.md), updated versions in [mockups/README.md](mockups/README.md)).

Phases follow [../roadmap/roadmap.md](../roadmap/roadmap.md): **1b** foundation (weeks 3 to 10), **2** store MVP (weeks 11 to 24), **3** release and pilot (weeks 25 to 30), **4** after launch (from week 31). Task numbers refer to the Issue 7 task table in the roadmap.

## Identity rules: storefront versus dashboard

The two products share one token set, one font and one component library, but they must not look like the same product. They also run on different hosts (the dashboard host and each store host, see [../architecture/overview.md](../architecture/overview.md)).

| | Dashboard: "the calm ledger" | Storefront: merchant-first |
| --- | --- | --- |
| Who it is for | Shop owner and staff, often on a laptop, sometimes on a phone between deliveries | Shoppers in Nepal, mostly on mid-range Android phones on mobile data |
| Whose identity leads | The platform's, kept quiet | The merchant's: logo, brand colour, photos |
| Accent | Petrol blue `oklch(0.50 0.10 210)`, only for the primary action, the selected nav item, links and focus rings | The merchant's computed accent ([tokens.md](tokens.md#merchant-brand-colour-approved-rule)); the primary button is always the merchant's accent |
| Colour elsewhere | Means status only | Comes from product images; platform chrome stays neutral |
| Density | Dense: 14 px body, 32 px controls on desktop, 40 px table rows | Roomy: 16 px body, 44 px targets, large images |
| Surfaces | Borders, no shadows; cards only for real units | Product imagery leads; cards for products and the order summary |
| Headings | Inter | Inter, or one of six curated heading faces chosen by the merchant (body stays Inter) |
| Rendering | Client-heavy routes | Server-rendered for SEO and speed; under 150 KB of JS on first load |
| Main job of each screen | Show what needs doing next | Show the product, the price and the delivery cost early, and make checkout short |

Rules (approved unless marked):

1. The dashboard never takes on a merchant's brand colour, except inside the branding preview in store settings.
2. The storefront never shows petrol blue unless the merchant picked a similar colour.
3. Status colours (success, warning, danger, info) are the same in both products and always come with a word.
4. Shared rules: left-aligned text, sentence case, no all-caps eyebrow labels, no gradient decoration, cards only where content is a real unit.
5. Proposed: the storefront shows no platform logo or "powered by" mark by default. Whether a removable footer credit appears is an open question for the owner.
6. Proposed: dashboard and storefront each have their own error pages and their own sign-in screens; a shopper never sees the dashboard's look, and staff never sign in on a store host.

## Design quality rules

The owner's master specification asks for a product that looks designed by people for this market, not a template. The rules below combine the owner's stated rules (the "Avoid" list in §13 of [the master specification](../specs/01-master-specification.md) and §6 of the [design research brief](../specs/03-design-research-brief.md)) with the approved rules in design-system.md and the lessons from the gallery research. The [cross-check](#master-specification-13-and-design-brief-cross-check) at the end of this file maps every owner item to the rule or screen that covers it.

**Do not use**

- Gradients as decoration: gradient buttons, gradient backgrounds, gradient text, gradient fills under chart lines, gradient "shimmer" skeletons. (Owner rule; design-system.md says "no gradient decoration".) A merchant's own photo or banner may contain gradients; the platform adds none.
- Glassmorphism: translucent blurred panels, frosted sidebars, `backdrop-filter` blur behind dialogs. Overlays use a plain `overlay` scrim. (Owner rule.)
- The generic AI dashboard: a grid of identical KPI cards with an icon in a coloured circle and a sparkline each, purple-to-blue accents, a big welcome banner, invented charts that show nothing the owner acts on. The overview leads with "Needs attention" instead. (Owner rule; approved overview concept.)
- Glow, neon, coloured shadows, and more than the two approved shadows.
- Decorative 3D, isometric illustrations, mascots, stock photos of people, and emoji used as icons.
- All-caps eyebrow labels above headings, and title case in UI text.
- Cards as default wrapping for every block; nested cards.
- Donut gauges, 3D charts, and dual-axis charts.
- Invented or placeholder figures in anything shown to a real merchant. Mockups and demo data are labelled "Sample data".
- Award-site art direction that needs photography a small Nepali shop cannot supply (full-screen video heroes, scroll-jacking, parallax).
- Animations longer than 300 ms (400 ms for product pictures), animation on repeated keyboard actions, or `transition: all`. Unnecessary animation of any length: motion is used only to show where something came from or went (a sheet sliding in, a menu opening), never for decoration, page-load reveals or looping effects. (Owner rule.)
- Excessive rounded cards: radius stays on the approved scale (6, 8 and 12 px; pills only for status badges), no large "bubble" corners, and no rounded card around content that is not a unit. (Owner rule.)
- Unnecessary decorative elements: background patterns, blobs, dividers with ornaments, icons that repeat the label next to them. (Owner rule.)
- Random colour choices: every colour comes from a token with a stated role ([tokens.md](tokens.md)); no one-off hex values in screens; no colour that means nothing. (Owner rule.)
- Overloaded interfaces: one primary action per view, at most four KPI figures on the overview, secondary actions in a "More" menu, rarely used settings behind their own page. If a screen needs a scroll of controls before the content, split it. (Owner rule.)
- Tiny unreadable text: nothing below 12 px (`text-xs`), body 14 px in the dashboard and 16 px on the storefront, inputs 16 px on mobile so phones do not zoom. (Owner rule; checked automatically in the review.)
- Inconsistent spacing and typography: only values from the 4 px spacing scale and the type scale in [tokens.md](tokens.md); no arbitrary Tailwind values such as `mt-[13px]` in screens (proposed: a lint rule flags them). (Owner rule.)
- Inconsistent component styles: screens use `packages/ui` components only, never a restyled one-off copy ([components.md](components.md)). (Owner rule.)
- Copying reference websites directly: Linear, Stripe, Shopify, Vercel, Raycast and the gallery sites are studied for what works, never copied in layout, wording, illustration or colour. (Owner rule.)

**Do**

- One primary button per view.
- Show money as `Rs 1,25,000` with lakh grouping, tabular figures, right-aligned in tables.
- Name what happened and the next action in every empty, error and success state.
- Design every state of a screen, not only the full one: loading, empty, error, success, disabled ([components.md](components.md#state-vocabulary)).
- Design the dark theme on its own and check it, not as an inverted light theme.
- Design for the phone first on the storefront, and check every dashboard screen on a phone too.
- Use real Nepali names, districts and NPR amounts in sample data so layouts are tested with realistic lengths.
- Design every screen intentionally: each one has a stated main job (see the layout concepts below) and nothing on it that does not serve that job.
- Choose usability over appearance when they conflict: readable sizes, clear labels and obvious actions win over a cleaner-looking layout. (Owner rule.)
- Keep button hierarchy consistent: primary, secondary, quiet and destructive mean the same thing on every screen ([components.md](components.md#actions)).
- Keep forms consistent: label above the field, helper or error text below, required fields marked the same way, the first error field focused on submit, the same save pattern (sticky save bar in editors, dialog buttons in dialogs).
- Confirm before anything destructive or hard to undo (cancel an order, delete a product, remove a team member, mark a payment as received) with a confirmation dialog that names the object and the consequence; use an Undo toast instead where the action can be reversed.
- Give feedback for every completed action with a toast, and for every failure with an inline error or banner.
- Make every screen work with the keyboard alone ([components.md](components.md#keyboard-accessibility)).

## Storefront screens

All storefront screens use the store's computed accent and heading face. Layout grid: 4, 8 and 12 columns, 1240 px max width ([tokens.md](tokens.md#layout)).

### MVP storefront (built before launch)

| Screen | Layout concept | Phase (task) |
| --- | --- | --- |
| Store shell: header, footer, theme | Header with logo, search and bag (category nav from `lg`, a menu drawer below it); optional one-line promo bar; footer with returns, contact and social links. Theme tokens (accent, heading face) rendered on the server so there is no flash of the wrong colour. Light and dark follow the shopper's device setting (`prefers-color-scheme`); a visible theme switch on the storefront is proposed, not decided. Skip link to the main content. | 1b (14) |
| Home | Fixed, ordered list of sections the merchant can reorder, hide and fill: hero (brand image and one call to action), category row, product grid, collection, banner, text. Not a free-form builder. Proposed: because collections move after launch (Issue 7), the MVP "collection" section is fed from a category, or hidden. | 2 (19) |
| Category listing | Title, product count, sort, and filters that matter for the category (price, size, colour, in stock) in a bottom sheet on phones and a left column from `lg` (proposed). Product grid 2, 3 then 4 across. "Load more" with a real link fallback for SEO (proposed). | 2 (19) |
| Search results | Same grid as category listing. Empty state suggests checking spelling and shows categories. | 2 (19) |
| Product page | Phone: full-bleed image carousel with counter, title, price and compare-at price, cash-on-delivery and returns marks under the price, colour swatches and size buttons (not drop-downs), stock line, delivery cost for the shopper's district, returns policy, sticky Add to bag bar. From 768 px two columns with inline quantity and Add to bag; from 1024 px thumbnails and a sticky info column. See the mockup. | 2 (19) |
| Cart | Line items with image, variant, quantity stepper, remove; subtotal and delivery charge shown in the cart (Baymard: surprise costs cause abandonment); one primary "Checkout" button. Proposed: a full page, plus a short "Added to bag" confirmation on the product page instead of a slide-out cart. | 2 (20) |
| Checkout (single page) | Contact (phone required, email), delivery address (province, district, municipality, street, landmark; no postal code), delivery method and cost, payment (cash on delivery or bank transfer), discount code, order summary always visible and collapsible on phones, "Place order, Rs 2,500" button. Guest checkout is the main path; about 12 fields. | 2 (21) |
| Order placed | Order number, what happens next per payment method (COD: pay the rider; bank transfer: the store's account details and reference to use, from store settings), items and total, status link sent by email. Offers account creation after the order, not before. | 2 (21) |
| Bank transfer details | Shown on the order-placed page and the order status page for bank-transfer orders: the merchant's payment instructions and the amount. Proposed and to confirm: a field for the shopper to add a transfer reference or screenshot, which the dashboard's Verify payment sheet assumes. | 2 (21) |
| Order status (guest link) | Reached from the emailed status link (token, 30 days). Status timeline, items, delivery address, payment state. No sign-in needed. | 2 (21) |
| Sign in | Email field, then a single 6-digit code field with Resend. One flow for sign-up and sign-in. Same message whether or not the email has an account. | 2 (22) |
| Account: orders | List of the shopper's orders at this store (including claimed guest orders), each linking to a detail view like the order status page. | 2 (22) |
| Account: profile | Name, phone, email (change by code, designed but not tested), sign out. Proposed: saved delivery addresses, if time allows in task 22; otherwise checkout prefills the last used address. | 2 (22) |
| Policy and contact pages | Returns, delivery, privacy and contact as plain text pages the merchant fills in settings (proposed). | 2 (28) |
| Errors | 404, 500, "store not found" (unknown host), and "store closed" (proposed). Each in the store's theme where the store is known, with a way back to the home page. | 1b (14) |

### Storefront after launch (Phase 4)

These are designed later, each with its own short design review. They are listed so MVP layouts leave room for them, not built.

| Screen or feature | Notes |
| --- | --- |
| Product reviews | After launch: moderation and spam work. The MVP product page has no stars or review count; that space holds delivery, payment and returns information. |
| Wishlist | After launch. No heart icons on product cards in the MVP. |
| Homepage builder, collections, navigation editor | After launch; the MVP uses fixed home sections. |
| Online payment (Khalti, eSewa, Fonepay) | Adds payment options and return pages to checkout. |
| Nepali language | Devanagari with Noto Sans Devanagari, Bikram Sambat date display. Layouts must allow longer strings from day one. |
| Phone (SMS) sign-in | Second channel on the same shopper auth tables, when a merchant needs it. |

## Dashboard screens

All dashboard screens sit in the shell: a 240 px sidebar fixed from 1024 px (collapsible to 56 px), a drawer with a 56 px top bar below that. Every list view follows one skeleton: navigation, a filter header, the main view, and an optional side sheet (from the Linear reference in design-system.md).

### Foundation and access (Phase 1b)

| Screen | Layout concept | Phase (task) |
| --- | --- | --- |
| Dashboard shell | Responsive navigation: sidebar fixed from 1024 px and collapsible to 56 px (collapse state remembered), a mobile drawer with a 56 px top bar below 1024 px. Sidebar with store switcher (one store in single-store installs), searchable navigation with counts (typing in the search field filters the navigation items; Enter opens the first match), account menu at the bottom with the theme choice (light, dark, system). Command menu (Ctrl/Cmd K) for pages, and from Phase 2 recent orders, products, customers and actions. Breadcrumbs on detail and settings sub-pages. One toast region for the whole app. A keyboard shortcut list opened with `?` (proposed). Skip link to the main content. Empty states for every section that is not built yet. | 1b (13) |
| Sign in | Centered narrow form (360 px) on `bg`: email, password, "Forgot password". No marketing panel or illustration beside it (proposed). | 1b (10, 13) |
| Verify email | "Check your inbox" with resend; landing page for the emailed link with success or expired states. | 1b (10, 13) |
| Forgot and reset password | Email form; reset form with the new password rules (minimum 10 characters); expired-link state. | 1b (10, 13) |
| Accept invitation | Shows store name, inviter and role; sign in or create account with the invited address only; expired, cancelled and wrong-account states. | 1b (10, 13) |
| Settings: team | Members table (name, email, role, last active), pending invitations with resend and cancel, "Invite" dialog with email and role (only roles at or below your own). Owner row cannot be removed. | 1b (10) |
| Settings: your account | Name, email, password change (signs out other sessions), active sessions with sign-out. | 1b (10) |
| Errors and no access | 404, 500 with `requestId`, and "You need the Admin role to view this" states. | 1b (13) |

### Store MVP (Phase 2)

| Screen | Layout concept | Phase (task) |
| --- | --- | --- |
| Overview | "Needs attention" leads (bank transfers to verify, low-stock variants, orders to ship today), with four KPI figures beside it (revenue, orders, average order, and cash still to collect in the Phase 1 mockup), revenue line chart for the last 30 days, recent orders. Two columns from 1280 px; KPIs 2 × 2 on phones. See the mockup. | 2 (27) |
| Orders list | Fulfilment tabs with counts (To ship, Out for delivery, Delivered, Returns, All), payment-method segmented control, payment-status chips, search, date filter. Table from 1280 px with a "To collect" column for COD; cards below 1280 px (the Phase 1 mockup keeps cards up to 1279 px because the sidebar leaves too little width; this widens the approved "cards below 768 px" rule and is proposed). Bulk select with a bulk bar (Mark as packed, Print labels). Verify payment opens a sheet for bank transfers. See the mockup. | 2 (23) |
| Order detail | Page (proposed, since the mockup dropped the side sheet from the list): items, totals, customer and delivery address, payment state with Verify payment or Mark COD collected, fulfilment actions, cancel with restock behind a confirm, timeline from the audit log, Print invoice. | 2 (23) |
| Verify payment sheet | Order total next to the amount the customer says they sent, transfer details and reference, two-step check, Not received / Mark as paid. | 2 (23) |
| Printable invoice | A4 print layout: store details and logo, order and customer details, line items, totals in NPR. No dashboard chrome. | 2 (24) |
| Products list | Table: image, title, status, stock, variants count, price range, category. Filters by status, category, stock. Bulk publish, unpublish, delete. Empty state offers Add product (and CSV import if built). | 2 (16) |
| Product editor | Two columns: title, description, media grid, options and variants table (price, compare-at, SKU, stock per variant) on the left; status, category, SEO on the right. Sticky save bar on unsaved changes. One column on phones with the side panel moved below. | 2 (16, 17) |
| Categories | Simple list with drag or move-up/down ordering, name, slug, product count; add and edit in a dialog. | 2 (16) |
| Inventory | Table of variants with SKU, on hand, low-stock threshold; adjust stock in a dialog with a reason; adjustment history per variant in a sheet. Low-stock filter linked from "Needs attention". | 2 (18) |
| Customers list | Table: name, email, phone, district, orders, total spent, last order. Search and filters. | 2 (25) |
| Customer detail | Contact details, addresses, order history, totals. Guest orders appear once claimed. | 2 (25) |
| Discounts | List of codes with status, usage and dates; editor for the one MVP type: percent or fixed amount off the order, with optional minimum, limit and dates. | 2 (29) |
| Settings: store details | Store name, logo, contact details, policy pages text. | 2 (28) |
| Settings: branding | Brand colour picker, heading face from the curated list, logo. Live preview of the storefront in light and dark, with the computed accent and the contrast result shown before saving. The only dashboard screen that shows the merchant's colour. | 2 (28) |
| Settings: payments | Cash on delivery on/off; bank transfer on/off with account details and instructions shown to shoppers. | 2 (28) |
| Settings: shipping | Flat rates by zone (for example Kathmandu valley, major cities, rest of Nepal) with delivery time and an optional free-delivery threshold, as in the product page mockup. | 2 (28) |
| Settings: notifications | Proposed: read-only list of the order emails the worker sends, with a "Send test email" button. Templates are fixed in the MVP. | 2 (26) |

### Built so far: storefront pages (roadmap task 19)

Home, category (`/c/{slug}`), product (`/p/{slug}`) and search (`/search`), server-rendered, with `sitemap.xml` and `robots.txt` per host. Code: `apps/web/src/features/store`. Checked with component tests and headless Chrome screenshots with placeholder images; not reviewed on a real phone or in dark mode.

Differs from the table above: the home sections are fixed (the merchant cannot reorder, hide or fill them, and the hero has no brand image); the product page has no colour swatches (options are text buttons), no quantity field, no cash-on-delivery mark (no payment setting exists yet) and lists every delivery zone instead of the shopper's district; "Add to bag" is disabled until the cart (task 20) is wired.

### Built so far: products and categories (roadmap task 16)

Code: `apps/web/src/features/catalog` and the routes under `apps/web/src/routes/admin/_dashboard/` (`products/`, `categories.tsx`). The screens call `/api/v1/admin/*` from the browser through `@storeforge/api-client`. They are covered by component tests with a fake API; they have not been through the visual review process below, in a real browser or on a phone.

| Screen | Built | Differs from the table above |
| --- | --- | --- |
| Products list `/admin/products` | Search, status and category filters (kept in the URL), sort by name or last change, cursor pages, publish, unpublish and archive per row, loading, empty, no-match and error states | No stock or category column, no stock filter, no bulk actions; image is a blank box (the list API sends no image); the table scrolls sideways on phones |
| New product `/admin/products/new` | Details, up to three options, one row per variant combination with SKU, price and compare-at price, "apply to all", categories, search listing; saved as a draft | No images or stock: photos are added on the product page after the first save |
| Product editor `/admin/products/{id}` | Details, categories and search listing with a sticky save bar; publish, unpublish, restore, archive; add, edit and delete variants; rename options and change their values; stale-edit (412) handling | Options can be added (existing variants get the first value) but not removed |
| Categories `/admin/categories` | Two levels, move up and down, add and edit in a dialog, show or hide, delete | No product count (the API does not send one) |

The `staff` role has no `products:read` permission, so these screens tell staff they are not available to their role. A role with read but not write access would get them read-only.

### Built so far: images, stock and settings (roadmap tasks 17, 18 and 28)

Code: `apps/web/src/features/catalog/product-images.tsx`, `features/stock` and `features/settings`. Covered by component tests with a fake API; not yet through the visual review process, in a real browser or on a phone. Prices everywhere use the store's currency from `GET /api/v1/admin/me`.

| Screen | Built | Differs from the table above |
| --- | --- | --- |
| Product editor, images | Upload several files, main image, move up and down, description (alt text), delete; each change is saved at once and keeps the editor's ETag | No drag and drop, no upload progress bar, no media library |
| Stock `/admin/stock` | Every variant, search by name or SKU, one product from the editor's "See and adjust stock" link, add, remove or set a counted total with reason and note, history per variant; open to staff | No low-stock filter or thresholds, no bulk edit; history names "You", "A team member" or "Automatic" because the API sends only the user id |
| Settings `/admin/settings` | One page: business details, promo line, returns link, social links, bank transfer instructions, logo, brand colour with light and dark preview and contrast, heading font, delivery zones and flat rates | Not split into sub-pages; no payment method switches, notifications, delivery time or free-delivery threshold (no API). The font preview uses the device's fonts because the web app does not serve the faces yet |
| Team `/admin/team` | Members and pending invitations; invite, change role, remove, resend, cancel; owner and admin only | No "last active" column (the API has no such data) |

### Built so far: overview key figures (roadmap task 27)

Code: `apps/web/src/features/overview` (tiles), `apps/api/src/modules/orders/sales-overview.service.ts` (`GET /api/v1/admin/overview/sales`, permission `orders:read`). Covered by component tests with a fake API and integration tests against PostgreSQL; not yet through the visual review process, in a real browser or on a phone.

| Figure | How it is counted |
| --- | --- |
| Revenue | Sum of order totals (after discount, with delivery) for orders placed in the last 30 days (today and the 29 days before, in the store's time zone), paid or not. Compared with the 30 days before. |
| Orders | Number of those orders. |
| Average order | Revenue divided by orders, rounded half up to a whole paisa. |
| Cash still to collect | Cash on delivery not yet marked received, whenever the order was placed, with how many of those orders are with a courier (shipped or delivered). |

Cancelled orders never count, and orders in a currency other than the store's are left out. The same days in the orders list (From and To set to the period, cancelled orders left out) give the same revenue and order count; an integration test checks this.

Differs from the table above: only the four figures are built. "Needs attention", the revenue chart and recent orders are not; the placeholder for "Needs attention" stays. The mockup's courier payout line has no data behind it and is left out.

### Release (Phase 3)

| Screen | Layout concept | Phase (task) |
| --- | --- | --- |
| First-owner setup | Shown once on a fresh install: create the owner account, name the store, choose currency (NPR) and time zone. Narrow centered form with steps shown as text ("Step 1 of 3"). | 3 (30) |
| Accessibility and speed pass | Not a screen: every screen above is re-checked against the review process below with real data. | 3 (34) |

### Dashboard after launch (Phase 4)

| Screen or feature | Notes |
| --- | --- |
| Two-factor setup and enforcement | TOTP and backup codes; enforceable per business for owners and admins. |
| Custom roles | Role editor over the permission list; a user can never grant what they do not hold. |
| Reviews moderation | Comes with storefront reviews. |
| Payment gateway settings | Khalti, eSewa, Fonepay credentials and test mode. |
| Homepage builder, collections, navigation editor | Replace the fixed home sections. |
| Reports beyond four KPIs | Designed against real data from the pilot. |
| API keys | Tested in the Phase 0 Better Auth proof of concept; proposed for after launch unless an integration needs it earlier. |
| Hosted multi-store: business sign-up, store switching, billing | For hosted mode only. |
| Nepali interface | With Bikram Sambat dates. |

## Visual review process

Every screen goes through this loop before it counts as done. design-system.md approves the loop; the steps below add detail, marked where proposed.

1. **Build all states.** The screen and every state it can be in: loading, empty, empty after filter, error, success, disabled, and long or awkward data (long Nepali names and addresses, Rs 99,99,999 totals, a product with 30 variants). Seed data covers each case (proposed: a `seed:review` script).
2. **Capture with Playwright.** Screenshots at phone, tablet and laptop widths, in light and dark. The approved widths are **375, 768, 1280 and 1440 px**. Proposed additions: 360 px (small Android phones) for storefront screens and 1024 px for dashboard screens, where the sidebar becomes fixed. Full-page shots plus the first viewport on phones (what shows before scrolling). Screenshots are saved as CI artifacts for each pull request.
3. **Run the automatic checks in the same Playwright run.**
   - No horizontal scroll: `document.documentElement.scrollWidth` equals the viewport width at every width.
   - No text below 12 px; mobile inputs at 16 px.
   - No console errors.
   - axe accessibility checks (part of CI; Lighthouse accessibility 95+).
   - Lighthouse CI budgets on storefront home, category, product, cart and checkout, and on the dashboard overview and order list ([../performance/strategy.md](../performance/strategy.md)).
   - Keyboard pass on key flows: Tab order, visible focus, Escape closes overlays (proposed: scripted for checkout, sign-in and the orders bulk actions).
   - Interaction states and navigation: hover, focus, pressed, open and closed menus, dialogs and sheets, the collapsed sidebar and the mobile drawer, the command menu, breadcrumbs and toasts are captured, not only the resting page. Overflow and broken layouts are checked at every width (the brief's §5).
4. **Look at the screenshots.** Compare side by side with the approved mockups and references, and against the [identity rules](#identity-rules-storefront-versus-dashboard) and [design quality rules](#design-quality-rules). Check alignment, spacing on the 4 px scale, one primary action, truncation, and that the dark theme reads well on its own.
5. **Fix and capture again.** Problems go back into the screen, then it is captured again. Repeat until the checks pass and nothing on the list remains.
6. **Owner review.** The screenshots for new screens go to the owner before the screen is marked done (proposed: in the pull request description). Task 12 in the roadmap notes that design quality "needs your eye".
7. **Keep a baseline.** Proposed: once a screen is approved, its key screenshots become Playwright visual baselines (`toHaveScreenshot`) so later changes that move it show up in CI.

**Known limitation.** In the environment used for Phase 0 and the Phase 1 mockups, the Playwright Chromium download was blocked, so the mockup checks used WeasyPrint and, for the v2 mockups, Qt WebEngine ([mockups/README.md](mockups/README.md)). Phase 1b sets up Playwright with Chromium in CI (task 6); until that works, no screen review counts as complete.

## Master specification §13 and design brief cross-check

Each requirement and "Avoid" item in §13 of [the master specification](../specs/01-master-specification.md), and each item in §3 to §6 of the [design research brief](../specs/03-design-research-brief.md), with where it is covered. Wording is the owner's.

**§13 Requirements**

| Requirement | Covered by |
| --- | --- |
| Light and dark themes. | Approved token set in both themes ([tokens.md](tokens.md)); dashboard theme choice in the account menu; storefront follows the device setting; every screen reviewed in both themes |
| Responsive navigation. | Dashboard shell; Store shell; [components.md](components.md#navigation-and-layout) |
| Collapsible sidebar. | Dashboard shell; Dashboard sidebar component |
| Mobile drawer. | Dashboard shell (below 1024 px); Store shell menu drawer; Mobile navigation drawer component |
| Searchable navigation. | Dashboard shell; Navigation search component |
| Command menu. | Dashboard shell; Command menu component |
| Breadcrumbs. | Dashboard shell; Breadcrumbs component |
| Consistent spacing. | Design quality rules (4 px scale only); review step 4 |
| Consistent button hierarchy. | Design quality rules; Button component's four variants |
| Consistent forms. | Design quality rules; [components.md](components.md#forms) |
| Accessible dialogs. | Dialog and Confirmation dialog components; [accessibility rules](components.md#accessibility-rules-for-every-component) |
| Toast notifications. | Design quality rules; Toast component |
| Loading skeletons. | Review step 1; Skeleton component; [state vocabulary](components.md#state-vocabulary) |
| Empty states. | Review step 1; Empty state component |
| Error states. | Review step 1; Error page and Inline banner components |
| Confirmation dialogs. | Design quality rules; Confirmation dialog component |
| Subtle transitions. | Motion tokens (150 to 250 ms, ease-out, reduced motion) in [tokens.md](tokens.md#motion) |
| Keyboard accessibility. | Design quality rules; review step 3; [keyboard accessibility](components.md#keyboard-accessibility) |

Typography (Inter or Geist) is settled as Inter in design-system.md; icons are Lucide. The visual inspiration list (Linear, Stripe, Shopify, Vercel, Raycast) is covered by [research-and-mockups.md](research-and-mockups.md), with the rule not to copy their interfaces.

**§13 Avoid**

| Avoid | Covered by (Design quality rules, "Do not use") |
| --- | --- |
| Excessive gradients. | Gradients as decoration |
| Excessive rounded cards. | Excessive rounded cards; cards as default wrapping |
| Unnecessary decorative elements. | Unnecessary decorative elements; decorative 3D and mascots |
| Random color choices. | Random colour choices |
| Generic AI dashboard designs. | The generic AI dashboard |
| Overloaded interfaces. | Overloaded interfaces |
| Tiny unreadable text. | Tiny unreadable text; review step 3 checks no text below 12 px |
| Inconsistent spacing. | Inconsistent spacing and typography |
| Unnecessary animations. | Animations rule |

"Every screen must be designed intentionally" and "Do not sacrifice usability for visual appearance" are the first two additions to the "Do" list.

**Design research brief §3 to §6**

| Brief item | Covered by |
| --- | --- |
| §3 Documented design system before major screens: type, colour and theme tokens, spacing, grid and breakpoints, radius, shadows and elevation | [design-system.md](design-system.md) (approved 17 December 2026) and [tokens.md](tokens.md) |
| §3 Buttons, inputs, dropdowns, dialogs, tables and cards | [components.md](components.md) |
| §3 Sidebar, navigation, headers and page layouts | Dashboard shell, Store shell; Navigation and layout components, including page layouts |
| §3 Charts, data visualization and dashboard patterns | Overview concept; Chart, KPI tile and Needs attention components |
| §3 Light and dark themes | See the §13 table above |
| §3 Loading, empty, error, success and disabled states | Review step 1; [state vocabulary](components.md#state-vocabulary) |
| §3 Tailwind, shadcn/ui and Lucide, customised rather than default styles | [components.md](components.md#customisations-that-apply-to-every-shadcnui-component) |
| §4 Storefront: premium, trustworthy, conversion-focused; product discovery; clear product, cart and checkout; mobile-first | Storefront screens; identity rules |
| §4 Storefront: configurable branding, colours, typography and themes | MVP: logo, brand colour and heading face (approved decision); wider theming is after launch |
| §4 Dashboard: clear hierarchy and navigation; product, order, customer and inventory management; tables, filters, forms, charts | Dashboard screens; Data table, filter and form components |
| §4 Distinct identities on one shared design system | [Identity rules](#identity-rules-storefront-versus-dashboard) |
| §5 Inspect rendered pages with Playwright at desktop, tablet and mobile; spacing, typography, overflow, interaction states, navigation; compare with references; iterate | [Visual review process](#visual-review-process), steps 2 to 5 |
| §6 Avoid list (generic AI layouts, gradients and glassmorphism, unnecessary animation, inconsistent spacing and typography, overloaded dashboards, random colours and inconsistent component styles, copying references) | Design quality rules, "Do not use" |
| §6 Present references, direction, palette, type, component strategy and layout concepts, then wait for approval | Done in Phase 0 ([research-and-mockups.md](research-and-mockups.md), [design-system.md](design-system.md)); approved 17 December 2026. New major screens still go to the owner (review step 6) |
