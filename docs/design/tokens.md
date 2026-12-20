# Design tokens

This file lists every design token the dashboard and the storefront share: colour in OKLCH for light and dark, the type scale, spacing, radius, shadows, breakpoints and motion. It is the lookup table for `packages/ui`. The decisions behind the values are in [design-system.md](design-system.md), which the owner approved on 17 December 2026; this file must never contradict it. Values that design-system.md does not give, and that this file adds to make the set complete, are marked **proposed**. A proposed value can change during Phase 1b without a new approval; an approved value changes only through a decision recorded in [../decisions/decisions.md](../decisions/decisions.md).

**Status: not built yet.** The tokens are planned for Phase 1b, task 12 ("Design tokens and base components", see [../roadmap/roadmap.md](../roadmap/roadmap.md)). The Phase 1 mockups in [design/mockups/](mockups/README.md) already use the approved values, but no product code does.

## How tokens are used

- Tokens live as CSS custom properties in `packages/ui` (see [../architecture/folder-structure.md](../architecture/folder-structure.md)), one block for light (`:root`) and one for dark (`.dark` and `prefers-color-scheme: dark` when the user has not chosen). Tailwind reads them, so screens write `bg-surface` or `text-secondary`, never a raw colour. (Proposed: the exact file layout is settled when the package is created.)
- Screens import components from `packages/ui`, not raw shadcn/ui primitives ([components.md](components.md)).
- The storefront uses the same token names. The merchant's brand colour replaces only the accent tokens, computed by the theme engine described below.
- A contrast script checks every text/background pair listed in this file in Phase 1b. design-system.md calls the colour values "starting values, verified by a contrast script in Phase 1", so a value that fails is adjusted there and the change is recorded here.

## Colour

### Neutral and accent tokens (approved)

All values come from design-system.md section "Color tokens". The platform accent is petrol blue at hue 210.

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

Light neutrals carry a faint warm cast (hue 80); dark neutrals a faint cool cast (hue 250). Text tokens use hue 250 in both themes.

### Status tokens (approved)

| Token | Meaning | Light | Dark |
| --- | --- | --- | --- |
| `success` | Paid, delivered | `oklch(0.52 0.12 150)` | `oklch(0.74 0.14 150)` |
| `warning` | Low stock, pending | `oklch(0.55 0.13 70)` | `oklch(0.80 0.13 80)` |
| `danger` | Failed, cancelled, destructive | `oklch(0.53 0.17 27)` | `oklch(0.72 0.15 25)` |
| `info` | Neutral notices | `oklch(0.52 0.11 250)` | `oklch(0.74 0.11 250)` |

Each status colour has a `-subtle` background at lightness 0.95 in light and 0.28 in dark, on the same hue (approved). Status is never shown by colour alone: every badge carries a word.

**Proposed `-subtle` chroma.** design-system.md fixes lightness and hue but not chroma. Proposed starting values, chosen to match the `accent-subtle` pattern (low chroma in light, a little more in dark):

| Token | Light (proposed) | Dark (proposed) |
| --- | --- | --- |
| `success-subtle` | `oklch(0.95 0.035 150)` | `oklch(0.28 0.045 150)` |
| `warning-subtle` | `oklch(0.95 0.040 70)` | `oklch(0.28 0.045 80)` |
| `danger-subtle` | `oklch(0.95 0.030 27)` | `oklch(0.28 0.050 25)` |
| `info-subtle` | `oklch(0.95 0.025 250)` | `oklch(0.28 0.040 250)` |

**Proposed warning adjustment.** The Phase 1 mockups move light `warning` to `oklch(0.50 0.12 65)` so that amber text on `warning-subtle` reads with more contrast ([mockups/README.md](mockups/README.md)). This is a proposed change, not yet adopted. The token stays at the approved `oklch(0.55 0.13 70)` until the Phase 1b contrast script measures both values; if the approved value fails 4.5:1 for text on `warning-subtle`, the darker value replaces it and decisions.md records the change.

### Derived tokens (proposed)

These are needed by components but not named in design-system.md. Each one follows a rule that design-system.md states for the merchant accent or for elevation.

| Token | Role | Light (proposed) | Dark (proposed) | Rule it follows |
| --- | --- | --- | --- | --- |
| `accent-hover` | Hover and pressed fill of primary buttons | `oklch(0.45 0.10 210)` | `oklch(0.77 0.11 210)` | "hover at L minus 0.05" (merchant accent rule); in dark the step goes toward more contrast with the near-black label |
| `on-accent` | Text and icons on an `accent` fill | `oklch(1 0 0)` | `oklch(0.17 0.006 250)` | White on accent in light; near-black in dark, as the merchant rule says |
| `on-danger` | Text on a destructive button | `oklch(1 0 0)` | `oklch(0.17 0.006 250)` | Same as `on-accent` |
| `focus-ring` | Focus outline | equals `accent` | equals `accent` | Accent is used for focus rings (approved); the ring is 2 px with a 2 px offset in `bg` |
| `surface-raised` | Menus, popovers, dialogs in dark mode | equals `surface` | `oklch(0.25 0.007 250)` | "In dark mode elevation is a lighter surface plus border" |
| `overlay` | Scrim behind dialogs, sheets and the mobile drawer | `oklch(0.22 0.010 250 / 0.40)` | `oklch(0.10 0.006 250 / 0.60)` | Built from `text-primary` / `bg` hues; no blur behind it |
| `skeleton` | Loading placeholders | equals `surface-sunken` | `oklch(0.24 0.006 250)` | Skeletons shaped like final content (approved) |

### Merchant brand colour (approved rule)

The merchant picks one brand colour in store settings. The theme engine, run on the server:

1. Converts it to OKLCH and keeps its hue.
2. Clamps chroma (proposed limit: 0.16, so that buttons do not read as neon).
3. Lowers lightness until white text on it reaches 4.5:1. That value becomes the store's `accent`. `accent-hover` is L minus 0.05; `accent-subtle` is L 0.95 with the same hue.
4. In dark mode, raises lightness until near-black text passes 4.5:1.
5. If no lightness passes (bright yellow, neon green), the original colour is kept as `brand-decorative` for banners and borders only, and buttons and links use the computed shade.

The api half is built (task 28): `describeStoreTheme` in `packages/ui/src/lib/store-theme.ts` returns both themes with the measured contrast, `PATCH /admin/settings/theme` returns it, and `GET /store/storefront` publishes it as `theme`; the 4.5:1 rule is tested for yellow, neon green, black and white as well as normal colours. The settings screen previews both themes and shows the contrast result before saving ([screens.md](screens.md#store-mvp-phase-2)). Only the accent family changes per store; neutrals, status colours and type stay platform tokens.

## Typography

**Families (approved).** Inter (variable) for both products, with true tabular figures. Noto Sans Devanagari is the fallback for Nepali text, loaded only when a Nepali locale or Devanagari content is present. Storefront themes may swap the heading face from a curated list of six; body text stays Inter. The six heading faces were chosen with task 28 (store settings): Fraunces, Playfair Display, Lora, Space Grotesk and DM Serif Display, plus Inter itself as the default (keys in `HEADING_FONTS`, `packages/contracts/src/settings.ts`). The api stores and publishes the key; subsetting and self-hosting the font files is still to do in the web app, and until then headings use Inter.

| Token | Size / line height (px) | Weight | Use |
| --- | --- | --- | --- |
| `text-xs` | 12 / 16 | 500 | Badges, table meta |
| `text-sm` | 13 / 20 | 400 | Table cells, helper text |
| `text-base` | 14 / 20 | 400, labels 500 | Dashboard body and forms |
| `text-md` | 16 / 24 | 400 | Storefront body, all inputs on mobile |
| `text-lg` | 18 / 28 | 600 | Section titles |
| `text-xl` | 24 / 32 | 600 | Dashboard page titles, KPI values |
| `text-2xl` | 32 / 40 | 600 | Storefront H1 on mobile |
| `text-3xl` | 44 / 48 | 600 | Storefront H1 on desktop |

Rules (approved):

- Sizes of 24 px and up use `letter-spacing: -0.01em`.
- Tables, prices, quantities, order numbers and KPIs use `font-variant-numeric: tabular-nums`.
- Money is NPR with lakh grouping through `Intl.NumberFormat('en-IN')`: `Rs 1,25,000`. Money is right-aligned in tables.
- Sentence case everywhere; no all-caps eyebrow labels.
- No text below 12 px (the Phase 1 mockups hold to this).

Proposed additions:

- `Rs` and the amount are joined by a no-break space so they never wrap apart (as the Phase 1 mockups do).
- Weights in use: 400, 500, 600 only. No 700 or 300, to keep the variable font subset small.
- Dashboard body uses `text-base` (14 px); on the storefront the body is `text-md` (16 px). Mobile storefront secondary text may use 14 px (`text-base`) but nothing smaller except image counters and badges at 12 px.

## Spacing and sizing

**Spacing scale (approved): 4 px base.** The steps match Tailwind's default spacing scale, so the Tailwind class names can be used directly.

| Step (px) | 4 | 8 | 12 | 16 | 20 | 24 | 32 | 40 | 48 | 64 | 96 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Tailwind class suffix | `1` | `2` | `3` | `4` | `5` | `6` | `8` | `10` | `12` | `16` | `24` |

Values off this scale are not used for padding, gaps or margins.

**Control and row sizes (approved).**

| Item | Size |
| --- | --- |
| Dashboard controls (button, input, select), desktop | 32 px tall |
| Dashboard controls, touch | 40 px tall |
| Table rows | 40 px; 32 px in compact mode |
| Minimum hit area | 24 px; 44 px on mobile |
| Input text on mobile | 16 px (prevents zoom on focus) |

Proposed: storefront primary buttons are 44 px tall on all widths, and the sticky mobile Add to bag button is 52 px tall, as in the Phase 1 product-page mockup.

## Layout

| Item | Value | Status |
| --- | --- | --- |
| Storefront grid | 4 columns on mobile, 8 on tablet, 12 on desktop | Approved |
| Storefront max width | 1240 px | Approved |
| Product grid | 2, 3, then 4 across | Approved |
| Dashboard forms | max 720 px wide | Approved |
| Dashboard tables | full width | Approved |
| Dashboard sidebar | fixed from 1024 px, 240 px wide, collapsible to 56 px; a drawer below 1024 px | Approved |
| Storefront grid gutters | 16 px mobile, 24 px tablet and up | Proposed |
| Page side padding | 16 px mobile, 24 px tablet, 32 px desktop | Proposed |
| Dashboard top bar below 1024 px | 56 px tall | Proposed (as in the Phase 1 mockups) |
| Right-side sheet width | 440 px from 768 px; bottom sheet below | Proposed (as in the Phase 1 orders mockup) |

## Radius

| Token | Value | Use | Status |
| --- | --- | --- | --- |
| `radius-sm` | 6 px | Badges, checkboxes | Approved |
| `radius-md` | 8 px | Buttons, inputs | Approved |
| `radius-lg` | 12 px | Dialogs, popovers, product cards | Approved |
| `radius-full` | 9999 px | Status badges only (pills) | Approved |
| `radius-none` | 0 | Full-bleed product images on mobile, table cells | Proposed |

## Elevation and shadows

The approved rule: dashboard panels use borders and no shadow. There is one soft shadow for menus and popovers and one for dialogs and sheets. In dark mode elevation is a lighter surface plus a border, not a shadow.

design-system.md does not give shadow values. Proposed:

| Token | Light (proposed) | Dark |
| --- | --- | --- |
| `shadow-popover` | `0 4px 12px oklch(0.22 0.010 250 / 0.08), 0 1px 2px oklch(0.22 0.010 250 / 0.06)` | none; `surface-raised` plus `border` |
| `shadow-dialog` | `0 16px 40px oklch(0.22 0.010 250 / 0.14), 0 2px 6px oklch(0.22 0.010 250 / 0.06)` | none; `surface-raised` plus `border` |

No other shadows exist. Cards, KPI tiles and tables get none. No coloured or glowing shadows.

**Stacking order (proposed).**

| Layer | z-index |
| --- | --- |
| Sticky table header, sticky save bar, sticky Add to bag | 10 |
| Sidebar and top bar | 20 |
| Dropdown menus, popovers, combobox lists | 30 |
| Overlay and drawer, sheet, dialog | 40 |
| Toasts | 50 |

Focus rings must never be hidden under sticky bars (approved; from the Vercel guidelines): sticky elements get `scroll-padding` on the scroll container so a focused element scrolls clear of them.

## Breakpoints

Tailwind defaults (approved):

| Name | Min width | Main layout changes |
| --- | --- | --- |
| (base) | 0 | Phone: single column, drawer navigation, stacked cards for tables |
| `sm` | 640 px | Wider phones and small tablets |
| `md` | 768 px | Tablet: storefront 8-column grid; product page two columns; data tables may switch from cards |
| `lg` | 1024 px | Dashboard sidebar becomes fixed; storefront 12-column grid |
| `xl` | 1280 px | Laptop: dashboard two-column overview; full orders table (see [screens.md](screens.md#store-mvp-phase-2)) |
| `2xl` | 1536 px | Large desktop |

Review widths used for screenshots are listed in [screens.md](screens.md#visual-review-process).

## Motion

| Token | Duration | Use | Status |
| --- | --- | --- | --- |
| `duration-fast` | 150 ms | Hover and press | Approved |
| `duration-menu` | 200 ms | Menus and popovers | Approved |
| `duration-sheet` | 250 ms | Sheets and drawers | Approved |
| `duration-visual` | 400 ms | Product pictures only: cross-fade and hover zoom | Added 20 December 2026 |
| `duration-reduced` | 100 ms | Fade that replaces movement under `prefers-reduced-motion` | Approved |
| `ease-out` | `cubic-bezier(0.23, 1, 0.32, 1)` | All enter motion | Approved |
| `ease-in` | `cubic-bezier(0.4, 0, 1, 1)` | All exit motion | Added 20 December 2026 |
| `ease-in-out` | `cubic-bezier(0.4, 0, 0.2, 1)` | Something that changes state in place (a field, a checkbox, a fade between two pictures) | Added 20 December 2026 |
| Exit durations | about 25 % faster than enter: 110 ms, 150 ms, 190 ms | Closing menus, popovers, sheets | Rule approved; exact values proposed |
| `spinner-delay` | 200 ms | Spinners appear only if work takes longer than this | Proposed (design-system.md cites 150 to 300 ms) |
| `toast-duration` | 5 s; 8 s when the toast has Undo | Auto-dismiss | Proposed |

Rules (approved):

- Only `transform` and `opacity` move things. Colours, borders and shadows may ease on a control that changes state. One exception: an opening `<details>` animates its height. Never `transition: all`.
- UI motion stays under 300 ms. Product pictures may take 400 ms.
- The command menu and keyboard actions open instantly, with no animation.
- Under `prefers-reduced-motion`, movement becomes a 100 ms fade.
- Nothing waits for an animation: a request starts on the press, and a leaving item fades while it runs.

How to use them (in `packages/ui`):

| Need | Use |
| --- | --- |
| Something pressed like a button | the `press` utility |
| A control whose colours follow its state | the `ease-state` utility |
| Content that appears after an action (an error, a step, a result) | `animate-enter` |
| A value that changes in place (a total, a count, a label) | `<Swap value={...}>`; the first value is never animated |
| Removing an item | `leave(element, done)`, with `useListMotion()` on the list so the others glide |
| Dialogs, sheets, menus, toasts | nothing: they enter and leave by themselves |

The storefront's own motion (page cross-fade, header, gallery, filters) is in `apps/web/src/features/store/motion.css`.

## Icons (proposed)

Lucide line icons (shadcn/ui's default set), 16 px in dense dashboard UI and 20 px elsewhere, 1.5 px stroke, `currentColor`. The Phase 1 mockups use Lucide-style icons. Icon-only buttons always have an accessible name ([components.md](components.md#accessibility-rules-for-every-component)).
