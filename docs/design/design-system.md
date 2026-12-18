# UI design system

> Part of the Phase 0 architecture approved by the owner on 17 December 2026. Source: the Phase 0 architecture proposal (full copy in `docs/_source/phase0-architecture-proposal.md`).

### 10. UI design system specification

One token set drives two products: a calm, dense dashboard with a single petrol-blue accent, and a storefront where the merchant’s brand color leads and the platform recedes. Both use Inter, OKLCH color tokens, a 4 px spacing scale and shadcn/ui components copied into `packages/ui` and restyled.

**Skills and references used.** I applied the installed `frontend-design` and `web-design-system` skills, and `unslop` for this text. UXKIN’s library of real-site design systems is not connected, so the references below are pages I opened directly. Impeccable, UI UX Pro Max and skills for Emil Kowalski’s or Vercel’s guidance are not installed; I read Emil Kowalski’s and Vercel’s published guidance instead. On 17 December 2026 I browsed five of the galleries you listed (Awwwards, Behance, Mobbin, Godly, Refero) without signing in; Dribbble was blocked by a rate limit. The notes, screenshots and three mockups are under Issue 6.

| Reference | What I take from it |
| --- | --- |
| [Linear: how we redesigned the UI](https://linear.app/now/how-we-redesigned-the-linear-ui) | Generate themes from three inputs (base, accent, contrast) in LCH instead of hand-picking 98 variables. Every view shares one skeleton: navigation, a filter header, the main view, an optional side panel. |
| [Stripe: accessible color systems](https://stripe.com/en-es/blog/accessible-color-systems) | Build contrast into the scale: in a perceptually uniform space, steps five levels apart pass 4.5:1 for text. Contrast and vibrancy are separate goals; passing WCAG can still look muddy. |
| [Vercel Web Interface Guidelines](https://vercel.com/design/guidelines) | Tabular numbers in comparisons; `:focus-visible` rings never hidden by sticky bars; 24 px minimum hit area (44 px on mobile); 16 px inputs on mobile; skeletons that match final layout; spinners delayed 150 to 300 ms; never `transition: all`. |
| [Emil Kowalski: great animations](https://emilkowal.ski/ui/great-animations) | Keep UI motion under 300 ms with ease-out; no animation on keyboard actions repeated all day; animate only transform and opacity; respect reduced motion. |
| [Baymard: checkout UX](https://baymard.com/learn/checkout-flow-ux-optimization) | 40% abandon over surprise costs and 18% over forced accounts: show delivery charge in the cart, make guest checkout the main path, aim for about 12 fields instead of the 19.9 average. |
| [Baymard: product pages](https://baymard.com/blog/current-state-ecommerce-product-page-ux) | Show sizes as buttons, not drop-downs (57% of sites still hide them); show the total and the return policy near Add to cart. |

The gallery pages I viewed, with their status and lessons, are in the table under Issue 6.

**Visual direction**

- **Dashboard, “the calm ledger”.** Neutral surfaces with a faint warm cast, borders instead of shadows, one accent used only for the primary action, the selected nav item, links and focus rings. Color otherwise means status. Money is the most designed element: tabular figures, NPR with lakh grouping (Rs 1,25,000, via `Intl.NumberFormat('en-IN')`), right-aligned in tables.
- **Storefront, merchant-first.** The merchant’s logo, brand color and photos carry the identity; platform chrome stays quiet. Product imagery leads, prices and delivery cost are visible early, and the primary button is always the merchant’s accent.
- **Shared rules.** Left-aligned text, sentence case, no all-caps eyebrow labels, no gradient decoration, cards only where content is a real unit (a product, an order summary), not as default wrapping.
- **Nepal context.** Many shoppers are on mid-range Android phones and patchy 4G: storefront pages target under 150 KB of JS on first load, AVIF/WebP images with `srcset`, and fonts subset and preloaded. Checkout asks for phone number (delivery riders call for COD) and province, district and municipality instead of a postal code. Dates show AD by default, with a Bikram Sambat display option planned once Nepali is added.

**Typography.** Inter (variable) for both products: it has true tabular figures and stays legible at 12 to 13 px in dense tables on low-DPI Windows screens, where Geist is less tested. Noto Sans Devanagari is the fallback for Nepali text, loaded only when a Nepali locale or Devanagari content is present. Storefront themes may swap the heading face from a curated list of six; body text stays Inter.

| Token | Size / line height | Weight | Use |
| --- | --- | --- | --- |
| `text-xs` | 12 / 16 | 500 | Badges, table meta |
| `text-sm` | 13 / 20 | 400 | Table cells, helper text |
| `text-base` | 14 / 20 | 400, labels 500 | Dashboard body and forms |
| `text-md` | 16 / 24 | 400 | Storefront body, all inputs on mobile |
| `text-lg` | 18 / 28 | 600 | Section titles |
| `text-xl` | 24 / 32 | 600 | Dashboard page titles, KPI values |
| `text-2xl` | 32 / 40 | 600 | Storefront H1 on mobile |
| `text-3xl` | 44 / 48 | 600 | Storefront H1 on desktop |

Sizes of 24 and up use -0.01em letter spacing. Tables, prices, quantities, order numbers and KPIs use `font-variant-numeric: tabular-nums`.

**Color tokens (starting values, verified by a contrast script in Phase 1)**

| Token | Role | Light | Dark |
| --- | --- | --- | --- |
| `bg` | Page background | `oklch(0.985 0.003 80)` | `oklch(0.17 0.006 250)` |
| `surface` | Panels, tables, popovers | `oklch(1 0 0)` | `oklch(0.21 0.006 250)` |
| `surface-sunken` | Sidebar, input fill | `oklch(0.965 0.004 80)` | `oklch(0.15 0.006 250)` |
| `border` | Dividers, outlines | `oklch(0.90 0.005 80)` | `oklch(0.30 0.008 250)` |
| `border-strong` | Input outlines, hover | `oklch(0.82 0.006 80)` | `oklch(0.40 0.010 250)` |
| `text-primary` | Body and headings | `oklch(0.22 0.010 250)` | `oklch(0.96 0.004 250)` |
| `text-secondary` | Labels, meta | `oklch(0.45 0.010 250)` | `oklch(0.75 0.008 250)` |
| `text-muted` | Placeholders, hints | `oklch(0.54 0.010 250)` | `oklch(0.62 0.008 250)` |
| `accent` | Primary action, focus, links | `oklch(0.50 0.10 210)` | `oklch(0.72 0.11 210)` |
| `accent-subtle` | Selected row, active nav | `oklch(0.95 0.025 210)` | `oklch(0.28 0.040 210)` |
| `success` | Paid, delivered | `oklch(0.52 0.12 150)` | `oklch(0.74 0.14 150)` |
| `warning` | Low stock, pending | `oklch(0.55 0.13 70)` | `oklch(0.80 0.13 80)` |
| `danger` | Failed, cancelled, destructive | `oklch(0.53 0.17 27)` | `oklch(0.72 0.15 25)` |
| `info` | Neutral notices | `oklch(0.52 0.11 250)` | `oklch(0.74 0.11 250)` |

Each status color also gets a `-subtle` background at L 0.95 (light) or 0.28 (dark). Status is never shown by color alone: badges always carry a word.

**Merchant brand color to tokens.** The merchant picks one brand color. The theme engine converts it to OKLCH, keeps its hue, clamps chroma, then lowers lightness until white text on it reaches 4.5:1; that becomes `accent`, with hover at L minus 0.05 and `accent-subtle` at L 0.95. Dark mode raises lightness until near-black text passes. A color that cannot pass at any lightness (bright yellow, neon green) stays available as a decorative brand color for banners and borders, while buttons and links use the computed shade. The settings screen previews both themes and shows the contrast result before saving.

**Spacing, layout, shape and motion**

| Area | Decision |
| --- | --- |
| Spacing | 4 px base: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 96. Dashboard controls 32 px tall on desktop, 40 px on touch; table rows 40 px (32 px in compact mode). |
| Breakpoints | 640, 768, 1024, 1280, 1536 (Tailwind defaults). Dashboard sidebar is fixed from 1024 up (240 px, collapsible to 56 px) and a drawer below. |
| Grid | Storefront: 4 columns on mobile, 8 on tablet, 12 on desktop, 1240 px max width; product grid 2, 3 then 4 across. Dashboard forms max 720 px wide, tables full width. |
| Radius | 6 px badges and checkboxes, 8 px buttons and inputs, 12 px dialogs, popovers and product cards. Pills only for status badges. |
| Elevation | Dashboard panels use borders, no shadow. One soft shadow for menus and popovers, one for dialogs and sheets. In dark mode elevation is a lighter surface plus border. |
| Motion | 150 ms for hover and press, 200 ms for menus and popovers, 250 ms for sheets and drawers, all `cubic-bezier(0.23, 1, 0.32, 1)` ease-out; exits about 25% faster. Command menu and keyboard actions open instantly. Only transform and opacity animate. Under `prefers-reduced-motion`, movement becomes a 100 ms fade. |

**Component strategy.** shadcn/ui components are copied into `packages/ui`, restyled against the tokens above and wrapped where the product needs rules, so screens import our components, never raw primitives.

- **Buttons:** primary (accent fill, one per view), secondary (outline), quiet (text only), destructive (danger, always behind a confirm or undo). Loading keeps the label and adds a spinner.
- **Inputs:** label above, helper or error text below, error focused on submit, 16 px text on mobile, correct `inputmode` and `autocomplete`. Money inputs show Rs and store paisa.
- **Select and combobox:** native select on mobile storefront; searchable combobox in the dashboard for categories, customers and products.
- **Dialog and sheet:** dialogs for confirms and short forms; a right-side sheet for order and customer details so the list stays in view.
- **Data table:** TanStack Table with sticky header, sortable columns, saved filter chips, row selection with a bulk-action bar, row actions menu, and a stacked card layout below 768 px.
- **Feedback:** toasts for completed actions (“Order marked as shipped”, with Undo where possible), inline banners for problems that need action, skeletons shaped like the final content.
- **Navigation:** command menu (Ctrl/Cmd K) for pages, recent orders and actions; breadcrumbs on detail pages; searchable sidebar.
- **Empty, error and success states:** each names what happened and offers the next action (“No products yet. Add your first product or import a CSV”).
- **Charts:** line for revenue over time, bars for top products; one accent series, neutrals for comparison, values in tabular figures, no 3D or donut gauges.

**Dashboard layout concepts**

```text
Overview (1280 px)
+----------+-------------------------------------------------+
| Store v  |  Overview                       [Today v] [+ New]|
| Search   |  Revenue      Orders     Avg order   Visitors    |
|----------|  Rs 1,25,400  48         Rs 2,612    1,930       |
| Overview |  +------------------------------------------+    |
| Orders 3 |  | Revenue, last 30 days (line)             |    |
| Products |  +------------------------------------------+    |
| Inventory|  Needs attention        | Recent orders          |
| Customers|  3 unpaid bank transfers| #1042 Sita K. Rs 3,200 |
| Discounts|  5 low-stock variants   | #1041 Ram T.  Rs 1,150 |
| Settings |  2 orders to ship today | Top products           |
+----------+-------------------------------------------------+

Orders table
[Search orders]  [Status: Unfulfilled x] [Payment v] [Date v]
[ ] #   Customer     Date     Payment       Fulfilment  Total
[ ] 1042 Sita K.     17 Dec   Pending (COD) Unfulfilled Rs 3,200  ...
-> row click opens a right sheet: items, timeline, actions

Product editor (two columns)
| Title, description, media grid, variants table | Status   |
| (options: Size, Color; price, SKU, stock)      | Category |
|                                                | SEO      |
[ sticky save bar appears on unsaved changes: Discard | Save ]
```

The “Needs attention” block is the overview’s lead: it lists work with counts and links, because a shop owner opens the dashboard to find what to do next, not to admire charts.

**Storefront layout concepts**

```text
Home (mobile)            Product page (mobile)       Checkout (single page)
+------------------+     +------------------+        Contact: phone, email
| Logo    Search Bag|    | Image carousel   |        Delivery: province,
| Hero: brand image|     | 1/5  ...         |          district, municipality,
|  + one CTA       |     | Title            |          street, landmark
| Categories row   |     | Rs 2,400 Rs 3,000|        Delivery method + cost
| Product grid 2x  |     | Size [S][M][L]   |        Payment: (o) Cash on delivery
| Collections      |     | Color swatches   |                 ( ) Bank transfer
| Footer: returns, |     | Delivery to your |        Order summary (always visible,
|  contact, socials|     |  district: Rs 100|          collapsible on mobile)
+------------------+     | Returns policy   |        [Place order, Rs 2,500]
                         [Sticky: Add to bag]
```

Home sections come from a fixed, ordered list the merchant can reorder, hide and fill (hero, category row, product grid, collection, banner, text), not a free-form page builder. Guest checkout is the default path, with account creation offered after the order is placed.

**Review process.** Each screen is checked before it counts as done: Playwright screenshots at 375, 768, 1280 and 1440 px in light and dark, axe accessibility checks in CI, Lighthouse CI budgets on the storefront home, product and checkout pages, and a side-by-side comparison with the chosen references. Problems found go back into the screen, then it is captured again.

**Approval needed before major UI work**

- [ ] Inter for both products, with Noto Sans Devanagari as the Nepali fallback
- [ ] Petrol blue `oklch(0.50 0.10 210)` as the platform accent, with color otherwise reserved for status
- [ ] Borders instead of shadows in the dashboard; 8 px and 12 px radii
- [ ] “Needs attention” as the lead block of the dashboard overview
- [ ] Fixed, reorderable homepage sections instead of a free-form builder in the MVP
- [ ] Single-page guest checkout with Nepal address fields and phone required
- [ ] The gallery findings and the three mockups under Issue 6 (overview, orders, product page) as the direction for those screens

