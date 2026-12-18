# Component inventory

This file lists the UI components the dashboard and storefront need, which shadcn/ui component each one starts from, how we change it, which states it must draw (loading, empty, error, success, disabled) and its accessibility rules. It turns the "Component strategy" part of [design-system.md](design-system.md) into a checklist for `packages/ui`. Token names used here are defined in [tokens.md](tokens.md). Where this file adds detail that design-system.md does not state, the detail is marked **proposed**.

**Status: Phase 1b base set built** (tasks 12 to 14, branch `feat/ui-shells`); commerce-specific components arrive with the Phase 2 screens that need them ([../roadmap/roadmap.md](../roadmap/roadmap.md)). The "Phase" column below says when each component is first needed.

### What was built differently from this plan (Phase 1b)

- **Dialog, Confirmation dialog, Sheet and the mobile drawer** use the native `<dialog>` element (`showModal`), not Radix Dialog. The browser traps focus, makes the page inert and handles Escape; our wrapper returns focus to the trigger, blocks dismissal while a destructive action runs, and starts focus on the safe button. Reason: no extra JavaScript on the storefront, which needs the drawer and has a 150 KB budget. The right sheet is full width below 768 px rather than a bottom sheet (`side="bottom"` exists for screens that want it).
- **Toast** is our own small provider (`ToastProvider`, `useToast`), not sonner: polite region for success and info, assertive region for errors, errors stay until dismissed, at most three, timers pause on hover and focus, durations from `toast-duration`. Reason: the rules above are specific enough that a wrapper around sonner would be larger than the component.
- **Select** is the native `<select>` everywhere for now. The Radix select for the dashboard was not needed by any 1b screen.
- **Checkbox, Radio group and Switch** are native inputs (and a `role="switch"` button), styled with tokens, rather than Radix primitives.
- **Dropdown menu, Tooltip and Popover** use Radix as planned (`@radix-ui/react-dropdown-menu`, `-tooltip`, `-popover`).
- **Data table** ships as styled table primitives (`Table`, `TableHeaderCell` with `aria-sort` sort buttons, `TableState` for loading, empty and error rows). TanStack Table is added with the first Phase 2 list screen; the stacked card layout on phones and the bulk-action bar come with it.
- **Theme switch** lives in the dashboard account menu (Light, Dark, System). The choice is saved in an `sf_theme` cookie and applied on the server render; saving it per user waits for the account settings API.
- **Sidebar collapse** is remembered in an `sf_sidebar` cookie, so the server renders the right width.
- **Command menu** lists pages only (Phase 1b scope); it is a combobox in a native dialog and opens without animation.
- **Store theme engine** (`storeThemeCss` in `packages/ui`) turns the merchant's brand colour into the accent family for light and dark and is rendered on the server as a `<style>` block hoisted into `<head>`. Derived tokens added: `on-danger`, `surface-raised`, `overlay`, `skeleton`, and `brand` / `on-brand` (the original brand colour for the promo bar and logo mark).
- **No `/dev/ui` route yet.** Component states are covered by Testing Library tests; the review route is still an open item below.
- Also built: Banner (inline banner), Avatar, Breadcrumbs, Skip link, Page header, Money, Empty state, Skeleton, Icon button. The storefront search button is a placeholder until search exists (Phase 2).

## How components are organised

- shadcn/ui components are copied into `packages/ui` (see [../architecture/folder-structure.md](../architecture/folder-structure.md)), restyled against the tokens and wrapped where the product needs rules. Screens import our components, never raw Radix or shadcn/ui primitives (approved).
- A lint rule blocks imports of `@radix-ui/*` and of the copied primitives from app code (proposed).
- Each component has one story or demo page that shows every state listed below, used for the screenshot review in [screens.md](screens.md#visual-review-process). Proposed: a plain route in the dashboard app under `/dev/ui`, behind a development flag, rather than adding Storybook.
- Dashboard and storefront share components. Storefront variants differ only through tokens (merchant accent, heading face) and through the size rules in [tokens.md](tokens.md#spacing-and-sizing).

## State vocabulary

Every component that loads, submits or shows data must handle the states that apply to it. The same words are used in code (`state` props or render branches) and in reviews.

| State | What the user sees | Rules |
| --- | --- | --- |
| Loading | A skeleton shaped like the final content, or a spinner inside the control that started the work | Skeletons match the final layout so nothing jumps (CLS under 0.1, see [../performance/strategy.md](../performance/strategy.md)). Spinners appear only after `spinner-delay` (200 ms, proposed). A loading button keeps its label and adds a spinner (approved). |
| Empty | Says what is missing and offers the next action | "No products yet. Add your first product or import a CSV" (approved pattern). An empty filtered list says the filter found nothing and offers Clear filters, which is different from "nothing exists yet". |
| Error | Says what went wrong and what to do | Inline banner for problems that need action; field errors under the field; the first error field gets focus on submit (approved). Show the `requestId` from the problem-details response in a "Details" disclosure for support ([../api/conventions.md](../api/conventions.md)). Never show stack traces or raw codes as the message. |
| Success | Confirms a finished action | Toast for completed actions, with Undo where possible ("Order marked as shipped") (approved). Full-page success only where the user is done with a flow (order placed, invitation accepted). |
| Disabled | Control is visible but not usable | Use sparingly. Prefer explaining why: a disabled button gets a tooltip or helper text with the reason (proposed). Disabled controls use `text-muted` and keep 3:1 against the background for their outline. Never disable the submit button to hide validation; validate on submit instead (proposed). |

## Accessibility rules for every component

These apply to all components below and are checked by axe in Playwright on every pull request (Lighthouse accessibility 95+, see [../performance/strategy.md](../performance/strategy.md)).

- Target WCAG 2.2 level AA (proposed as the stated level; design-system.md's rules already require AA-level contrast and target sizes).
- Text contrast 4.5:1, large text and UI outlines 3:1, checked by the Phase 1b contrast script against both themes and against computed merchant accents.
- Visible `:focus-visible` ring (2 px `focus-ring`, 2 px offset), never removed, never hidden by sticky bars (approved).
- Hit area at least 24 px, 44 px on mobile (approved).
- Every icon-only button has an accessible name (`aria-label`) and a tooltip on hover/focus in the dashboard.
- Status is never shown by colour alone: badges carry a word (approved).
- Keyboard: every action reachable with Tab, Enter, Space, Escape and arrow keys as the WAI-ARIA pattern for that widget says. Radix primitives give most of this; wrappers must not break it.
- Inputs have a visible `<label>` above them (approved), not a placeholder used as a label. Errors are linked with `aria-describedby` and announced.
- Live regions: toasts use `role="status"` (or `alert` for errors); async table updates announce the new result count (proposed).
- Respect `prefers-reduced-motion` (100 ms fade instead of movement) and `prefers-color-scheme` when the user has not chosen a theme.
- Language: set `lang` on the page; Devanagari text gets `lang="ne"` once Nepali ships (after launch).

## Keyboard accessibility

§13 of [the master specification](../specs/01-master-specification.md) requires keyboard accessibility. Every screen must be usable with the keyboard alone; these rules add to the accessibility rules above.

- **Skip link.** The first Tab on every page shows "Skip to main content" (both apps).
- **Focus order** follows the visual order. No positive `tabindex`.
- **Focus management.** Opening a dialog, sheet, drawer or command menu moves focus into it; closing returns focus to the control that opened it. After a page navigation focus moves to the page heading (proposed). After a row is deleted focus moves to the next row, or to the table heading if none is left.
- **Overlays** close with Escape, except a confirmation dialog while its destructive action is running.
- **Composite widgets** (menus, tabs, segmented controls, radio groups, comboboxes, the command menu, the date picker) use arrow keys inside and a single Tab stop, as their WAI-ARIA pattern says.
- **Tables.** Sort buttons, row checkboxes and row action menus are reachable by Tab; Shift+click range selection has a keyboard equivalent (Shift+Space on a row checkbox, proposed).
- **Drag and drop** always has a keyboard alternative (move up and move down buttons for image and category order).
- **Dashboard shortcuts** (proposed, apart from Ctrl/Cmd K, which is approved): Ctrl/Cmd K opens the command menu; `/` focuses the navigation search or the page's search field; `?` opens the shortcut list; Ctrl/Cmd Enter saves in editors; Escape clears the table selection. Single-letter shortcuts never fire while focus is in a text field, and every shortcut is also reachable through a visible control or the command menu. The storefront has no custom shortcuts.
- **Tested** by the scripted keyboard passes in the [visual review process](screens.md#visual-review-process) and by axe.

## Inventory

Legend for "Base": the shadcn/ui component it starts from, or "custom" when built on our own.

### Actions

| Component | Base | Customisation | States | Accessibility notes | Phase |
| --- | --- | --- | --- | --- | --- |
| Button | `button` | Four variants (approved): **primary** (accent fill, one per view), **secondary** (outline, `border-strong`), **quiet** (text only), **destructive** (danger fill, always behind a confirm dialog or an Undo toast). Sizes: 32 px desktop dashboard, 40 px touch, 44 px storefront (proposed). `radius-md`. | Loading keeps the label and adds a spinner; disabled; pressed (`accent-hover`). | Native `<button>`; `aria-busy` while loading; icon-only buttons need `aria-label`. | 1b |
| Icon button | `button` (size `icon`) | Square, 32/40/44 px; quiet style by default. | Same as Button. | Name required; tooltip in dashboard. | 1b |
| Dropdown menu (row actions, "More") | `dropdown-menu` | `shadow-popover`, `radius-lg`, 200 ms open. Destructive items in `danger` text, separated at the bottom. | Disabled items with reason in helper text (proposed). | Arrow-key navigation, typeahead, Escape closes and returns focus. | 1b |
| Sticky save bar | custom | Appears on unsaved changes in editors: Discard and Save (approved, product editor concept). Bottom of viewport, above content, `z-index` 10. | Saving (loading button), save error (inline message in the bar), saved (bar leaves, toast). | Announced with `role="region"` and a label; does not cover the focused field (scroll padding). Leaving the page with unsaved changes asks for confirmation. | 2 |
| Bulk action bar | custom | Shows when table rows are selected: count, a money summary where useful ("Rs 11,350 to collect"), actions, Clear. Sticky above the table on larger screens, fixed to the bottom on phones with one action plus a menu (as in the Phase 1 orders mockup). | Running action (loading), partial failure ("2 of 5 could not be updated", with a list). | Focus moves to the bar when it appears only on keyboard selection; count is a live region. | 2 |

### Forms

| Component | Base | Customisation | States | Accessibility notes | Phase |
| --- | --- | --- | --- | --- | --- |
| Form field wrapper | `form` (React Hook Form) + `label` | Label above, helper or error text below (approved). Required marked with the word "required" in the label for screen readers and an asterisk visually (proposed). | Error focused on submit (approved); disabled; read-only. | `aria-invalid`, `aria-describedby` to helper and error. | 1b |
| Text input | `input` | 16 px text on mobile, correct `inputmode` and `autocomplete` (approved). `surface-sunken` fill or `surface` with `border-strong` outline (proposed: fill in dashboard, outline on storefront). | Error, disabled, read-only, with prefix/suffix. | Visible label; `autocomplete` tokens on checkout (`tel`, `email`, `name`, `address-line1`). | 1b |
| Money input | custom on `input` | Shows `Rs`, stores paisa as an integer (approved). Formats with lakh grouping on blur; accepts digits and one decimal point. | Error (negative, too many decimals). | `inputmode="decimal"`; the `Rs` prefix is part of the label text for screen readers. | 2 |
| Textarea | `textarea` | Auto-grow to a max height (proposed). | Error, disabled, character count when limited. | Count announced politely. | 1b |
| Rich text (product description) | custom (proposed: a small editor such as Tiptap with a fixed set of marks) | Bold, italic, lists, links only. Output sanitised; rendered through the one allowed sanitising wrapper ([../security/controls-checklist.md](../security/controls-checklist.md)). | Loading, error. | Toolbar buttons are a `toolbar` with arrow-key navigation. | 2 |
| Checkbox | `checkbox` | 16 px box, `radius-sm`, 24/44 px hit area. | Checked, indeterminate (select-all), disabled. | Label clickable. | 1b |
| Radio group | `radio-group` | On storefront checkout, payment and delivery options are large bordered rows with title, detail and price (proposed, from the checkout concept). | Selected, disabled with reason (e.g. COD not offered for this area). | Arrow keys move selection; group has a legend. | 1b / 2 |
| Switch | `switch` | For on/off settings that save immediately. | Saving, error (reverts and shows a toast). | `role="switch"`, label text says what it turns on. | 1b |
| Select | `select` | Native `<select>` on the mobile storefront (approved). Dashboard uses the Radix select for short fixed lists. | Error, disabled. | Native select gives the platform picker on phones. | 1b |
| Combobox | `command` + `popover` | Searchable, for categories, customers and products in the dashboard (approved). Async search with debounce. | Loading results, no results ("No customer matches 'Sita'. Create customer"), error. | ARIA combobox pattern; results count announced. | 2 |
| Option buttons (size, colour) | custom on `toggle-group` | Variant choice as bordered buttons, not drop-downs (approved, from Baymard and the Phase 1 product mockup). Colour as swatches with the name shown. 44 px minimum on phones. | Selected, unavailable (struck-through label plus "Out of stock" text), disabled. | `aria-pressed` buttons in a labelled group; unavailable state stated in text, not only a strike-through. | 2 |
| Quantity stepper | custom | Minus, number, plus; 44 px buttons on storefront. | At min/max (button disabled with reason), loading while the cart updates. | Input is `inputmode="numeric"`; buttons labelled "Decrease quantity" and "Increase quantity". | 2 |
| Nepal address fields | custom group | Province, district, municipality (dependent selects), street, landmark; phone required (approved, checkout concept). No postal code. | Loading district list, error. | Each select labelled; changing province clears and announces the dependent fields. | 2 |
| Email code input | custom on `input-otp` | One field for the 6-digit code from the shopper sign-in flow ([../security/authentication.md](../security/authentication.md)), with Resend after a delay. | Wrong code (generic message, tries left not revealed), expired, too many tries, sending. | `autocomplete="one-time-code"`, `inputmode="numeric"`; a single input (proposed) rather than six boxes, which work badly with screen readers and paste. | 2 |
| File and image upload | custom (drop zone) | Drag and drop plus a button; image grid with reorder and remove (product editor concept). | Uploading with progress, failed (retry), too large or wrong type, empty ("No images yet"). | Reorder works with keyboard (move up/down buttons), not only drag. | 2 |
| Date range picker | `calendar` + `popover` | Presets (Today, Last 7 days, Last 30 days, This month) first, calendar second (Mobbin lesson in [research-and-mockups.md](research-and-mockups.md)). AD dates; Bikram Sambat display planned with Nepali (after launch). | Invalid range. | Calendar grid keyboard navigation from Radix/react-day-picker. | 2 |

### Overlays

| Component | Base | Customisation | States | Accessibility notes | Phase |
| --- | --- | --- | --- | --- | --- |
| Dialog | `dialog` / `alert-dialog` | For confirms and short forms (approved). `radius-lg`, `shadow-dialog` (light) or `surface-raised` + border (dark), `overlay` scrim with no blur. Destructive confirms name the object: "Cancel order #1042? Stock will be returned." | Submitting, error inside the dialog. | Focus trapped, Escape closes (not for in-progress destructive actions), focus returns to the trigger. `alert-dialog` for destructive confirms. | 1b |
| Confirmation dialog | `alert-dialog` | Used before any destructive or hard-to-undo action: cancel an order, delete a product or category, remove a team member, revoke an invitation or API key, mark a bank transfer as received, change a domain. Title asks the question and names the object ("Cancel order #1042?"); body states the consequence ("Stock will be returned. The customer gets an email."); buttons are the verb ("Cancel order", in `danger` for destructive) and "Keep order" (secondary). Never "OK" / "Cancel". Where the action can be reversed, an Undo toast is used instead of a confirm (approved). Proposed: deleting a whole store asks the user to type the store name. | Submitting (confirm button loading, dialog cannot be dismissed), error (message inside the dialog, action not repeated). | `role="alertdialog"` with the title as its name and the consequence as its description; initial focus on the safe button (proposed); Escape closes unless the action is running. | 1b |
| Sheet | `sheet` | Right-side sheet for details and verification so the list stays in view (approved); 440 px from 768 px, bottom sheet on phones (proposed, as in the Phase 1 orders mockup). 250 ms slide. | Loading (skeleton of the detail), error, not found. | Same as Dialog; has a visible heading used as its accessible name. | 1b |
| Mobile navigation drawer | `sheet` (left) | Dashboard sidebar below 1024 px (approved). | — | Escape and close button shut it; focus returns to the menu button. | 1b |
| Popover | `popover` | `shadow-popover`, `radius-lg`, 200 ms. | — | Non-modal; Escape closes. | 1b |
| Tooltip | `tooltip` | Dashboard only, for icon buttons and truncated text; 12 px text on `text-primary` background (proposed). No tooltips on touch-only storefront controls. | — | Opens on focus as well as hover; never holds essential information. | 1b |
| Command menu | `command` (cmdk) in `dialog` | Ctrl/Cmd K for pages, recent orders and actions (approved). Opens instantly, no animation (approved). Groups: Pages, Recent, Orders, Products, Customers, Actions ("Create product", "Invite member", "Switch theme"). Results respect permissions: a user never sees a page or action their role lacks. Order numbers and phone numbers can be typed directly ("1042", "98..."). Also opened from the navigation search and from an icon button on the mobile top bar. | Loading results, no results ("No results for 'xyz'"), error (results from the API failed; pages still listed). | Combobox/listbox pattern; arrow keys move, Enter runs, Escape closes and returns focus; result count announced; shortcut shown in the sidebar search field. | 1b (pages) / 2 (orders, products, customers, actions) |

### Feedback

| Component | Base | Customisation | States | Accessibility notes | Phase |
| --- | --- | --- | --- | --- | --- |
| Toast | `sonner` | Completed actions, with Undo where possible (approved). Bottom right on desktop, bottom centre above any sticky bar on phones (proposed). No icons in colour boxes; a status word or icon in the status colour. One toast region per app; at most three visible, newer ones stack (proposed). Toasts confirm; they never carry the only copy of an error the user must act on (that goes in an inline banner or field error). Durations from `toast-duration` in [tokens.md](tokens.md#motion). | Success, error (stays until dismissed, proposed), with action. | `role="status"`; error toasts `role="alert"`; Undo reachable by keyboard before the toast leaves (pause on hover/focus). | 1b |
| Inline banner | `alert` | For problems that need action (approved). Status `-subtle` background, status-coloured icon and title, body in `text-primary`, one action. | info, success, warning, danger. | Not a live region unless it appears after a user action. | 1b |
| Badge | `badge` | Pills for status only (approved), `text-xs` 500, status `-subtle` background with status text, always a word. Neutral badge for counts in nav ("Orders 3"). | One per status value; the mapping of order, payment and fulfilment statuses to colours is defined once in `packages/ui` (proposed). | Colour plus word; counts in nav get "3 unfulfilled orders" as accessible text. | 1b |
| Skeleton | `skeleton` | `skeleton` token, shaped like the final content (approved); no shimmer gradient, a slow opacity pulse that stops under reduced motion (proposed). | — | `aria-busy="true"` on the region being loaded; skeleton itself hidden from screen readers. | 1b |
| Spinner | custom | Lucide loader icon, appears after `spinner-delay`. Only inside buttons and small areas. | — | `aria-hidden`; the parent carries `aria-busy` and the label. | 1b |
| Progress | `progress` | Image uploads, CSV import. | — | `aria-valuenow`, labelled. | 2 |
| Empty state | custom | Plain text: what is missing and the next action as a button (approved). Optional small line icon; no illustrations, mascots or 3D art (owner's quality rules, see [screens.md](screens.md#design-quality-rules)). | Empty, empty after filter, no permission ("You need the Admin role to view settings"). | Heading level fits the page outline. | 1b |
| Error page | custom | 404, 403, 500 and "store not found" pages for both apps, each with a way back. 500 shows the `requestId`. | — | Page title says the error. | 1b |

### Navigation and layout

| Component | Base | Customisation | States | Accessibility notes | Phase |
| --- | --- | --- | --- | --- | --- |
| Dashboard sidebar | `sidebar` | 240 px, collapsible to 56 px, fixed from 1024 px, `surface-sunken` background (approved). Store switcher at top, searchable navigation (approved), counts on items that need work. Active item uses `accent-subtle` with accent text. | Collapsed, loading counts. | `<nav>` with label; active item `aria-current="page"`; collapse state remembered. | 1b |
| Navigation search | custom on `input` + `sidebar` | Field at the top of the sidebar (approved: searchable navigation). Typing filters the navigation items in place, matching section and page names (including settings sub-pages); Enter opens the first match; the field shows the Ctrl/Cmd K hint and opens the command menu for anything beyond navigation (orders, products, customers). In the collapsed sidebar it becomes an icon button that opens the command menu. | No matches ("No page matches 'invoce'. Search everything with Ctrl K"). | `role="search"` with a label; the filtered list announces its count; `/` focuses it (proposed). | 1b |
| Theme switch | custom on `dropdown-menu` / `radio-group` | Light, Dark and System in the dashboard account menu; System is the default. The choice is saved per user and applied on the server render so there is no flash. Storefront: follows the device setting; a visible switch is proposed, not decided. | — | Radio-group semantics; the current choice is stated in text, not only by an icon. | 1b |
| Page layout | custom | Four page layouts shared by every dashboard screen: **list** (page header, filter header, table, optional side sheet), **detail** (breadcrumbs, header with status and actions, main column and side column from 1280 px), **settings** (settings navigation and one form per page), **editor** (form columns and the sticky save bar). Storefront layouts: shell, listing grid, product, checkout. One set of page padding and max widths from [tokens.md](tokens.md#layout). | Loading (skeleton of the layout), error, not found, no access. | Landmarks (`header`, `nav`, `main`, `aside`), one `<h1>`, skip link target on `main`. | 1b |
| Skip link | custom | "Skip to main content", hidden until focused, then shown at the top left in `surface-raised` with the focus ring. | — | First focusable element on every page in both apps. | 1b |
| Dashboard top bar (below 1024 px) | custom | 56 px: menu, store, search, one primary action (as in the Phase 1 mockups). | — | Menu button `aria-expanded`. | 1b |
| Page header | custom | Title (`text-xl`), optional breadcrumbs on detail pages (approved), actions on the right with at most one primary. | — | One `<h1>` per page. | 1b |
| Breadcrumbs | `breadcrumb` | Detail pages and settings sub-pages (approved: detail pages), for example "Orders / #1042" or "Settings / Payments". On phones only the parent link shows, as a back link ("← Orders", proposed). Long names truncate in the middle item with the full name in a tooltip. | — | `<nav aria-label="Breadcrumb">`, an ordered list, last item `aria-current="page"`. | 1b |
| Tabs | `tabs` | Underline style with counts ("To ship 16") as in the Phase 1 orders mockup; scroll sideways inside their row on phones. | Loading counts. | Tabs pattern for in-page panels; links (not tabs) when each view has its own URL (proposed: order views are URL filters, so they are links styled as tabs). | 2 |
| Segmented control | `toggle-group` | Small filters with counts (payment method on orders). Equal-width segments on phones. | — | Radio-group semantics. | 2 |
| Filter chips | custom | Removable chips for active filters; "Add filter" opens a popover (approved: saved filter chips; Mobbin lesson). | — | Each chip's remove button is labelled "Remove filter: Status Unfulfilled". | 2 |
| Pagination | `pagination` | Cursor-based Next/Previous for API lists ([../api/conventions.md](../api/conventions.md)); storefront category pages use "Load more" with a real link fallback for SEO (proposed). | Loading next page. | Links with clear names; focus moves to the first new item after "Load more". | 2 |
| Storefront header | custom | Merchant logo, search, bag with count; category nav from `lg` (approved concepts). Platform chrome stays quiet. Optional one-line promo bar ("Cash on delivery across Nepal"). | Bag updating. | Skip link to main content; bag button names the count ("Bag, 2 items"). | 1b |
| Storefront footer | custom | Returns, contact, social links (approved concept). | — | `<footer>` landmark; links, not icons alone. | 1b |
| Mobile sticky Add to bag bar | custom | Chosen variant, price and a 52 px Add to bag, safe-area padding (as in the Phase 1 product mockup); replaced by inline controls from 768 px. | Adding (loading), added (bag count updates, toast with View bag), out of stock (button disabled with reason, "Out of stock"). | Does not cover focused content; live region confirms the add. | 2 |

### Data display

| Component | Base | Customisation | States | Accessibility notes | Phase |
| --- | --- | --- | --- | --- | --- |
| Data table | `table` + TanStack Table | Sticky header, sortable columns, saved filter chips, row selection with a bulk-action bar, row actions menu, stacked card layout on small widths (approved). Rows 40 px, compact 32 px. Money right-aligned in tabular figures. | Loading (skeleton rows), empty, empty after filter, error (banner above the table with Retry), partial (some rows failed an action). | Real `<table>` with `<th scope>`; sort buttons in headers with `aria-sort`; selection checkboxes labelled with the row's identity ("Select order #1042"); card layout is a list with the same information. | 1b (base) / 2 (screens) |
| KPI tile | custom | Label, value (`text-xl`, tabular), change with its period ("+12% vs last 7 days") as text and a direction word (Mobbin lesson). 1 px gap grid lines, no card shadow (as in the Phase 1 overview mockup). | Loading, no data yet ("No orders yet"), error. | Value and change read as one sentence; direction not shown by colour or arrow alone. | 2 |
| Needs attention list | custom | Rows of work with counts and links ("3 bank transfers to verify") (approved lead block of the overview). Each row is one link. | Empty ("Nothing needs you right now"), loading, error. | A list of links; count is part of the link text. | 2 |
| Chart | custom (proposed: a small SVG chart library or Recharts) | Line for revenue over time, bars for top products; one accent series, neutrals for comparison, values in tabular figures, no 3D or donut gauges (approved). No gradient fills under lines. | Loading (skeleton the chart's size), not enough data ("Revenue appears after your first orders"), error. | A visually hidden table or summary sentence carries the data; colours meet 3:1 against the background. | 2 |
| Description list | custom | Label/value pairs in detail sheets (order, customer). | Missing value shown as an em dash with an accessible "Not provided". | `<dl>`. | 2 |
| Timeline | custom | Order history: placed, paid, packed, shipped, delivered, cancelled, with who and when (from the audit log). | Loading, error. | Ordered list, newest first, times as `<time>`. | 2 |
| Money | custom | Formats paisa to `Rs 1,25,000` with `Intl.NumberFormat('en-IN')`, no-break space, tabular figures; strike-through compare-at price on storefront with accessible text "Was Rs 3,000". | — | Strike-through price read as "was". | 1b |
| Product card | custom (uses `card` styles) | Image (AVIF/WebP with `srcset`, fixed aspect ratio), title, price, compare-at price, "Out of stock" label. `radius-lg`. No hover zoom or overlay buttons on touch (proposed). | Loading (skeleton), no image (neutral placeholder with the product initial, proposed), out of stock. | Whole card is one link with the product name as its text; image `alt` from the product's alt text or empty if decorative. | 2 |
| Order summary | custom (uses `card` styles) | Items, subtotal, discount, delivery charge, total; always visible at checkout, collapsible on mobile (approved). | Updating (totals skeleton), error (price changed, stock gone). | Collapsed state shows the total and an `aria-expanded` toggle. | 2 |
| Image gallery | `carousel` | Storefront product images: full-bleed swipe with counter on phones, thumbnails on desktop (as in the Phase 1 product mockup). | Loading, single image (no controls). | Previous/next buttons labelled; counter "Image 1 of 5"; no autoplay. | 2 |
| Avatar | `avatar` | Staff and customer initials; no stock photos. | Missing image falls back to initials. | Decorative when the name is next to it. | 1b |

## Customisations that apply to every shadcn/ui component

- Replace shadcn/ui's default `--primary`, `--muted` and similar variables with our token names, or map them once in `packages/ui` (proposed: map once, so upgrades from shadcn/ui stay easy to diff).
- Remove default `transition-all` classes; use `transition-[transform,opacity]` or colour transitions only, with the motion tokens.
- Remove any default shadow from cards and inputs; borders only in the dashboard.
- Default sizes become 32 px (dashboard desktop) and 40 px (touch) per [tokens.md](tokens.md#spacing-and-sizing).
- No gradient, blur or translucent "glass" backgrounds on any component.
- Transitions stay subtle: only the motion tokens (150, 200 and 250 ms, ease-out), only `transform` and `opacity`, nothing on keyboard-opened menus or the command menu, and a 100 ms fade under reduced motion.
- Radius only from the approved scale; no component gets a larger radius than `radius-lg`, and cards are not nested.
- No arbitrary spacing or font-size values inside components; only the spacing and type scales from [tokens.md](tokens.md).

## Master specification §13 cross-check

The §13 requirements in [the master specification](../specs/01-master-specification.md) that are met by components, word for word, with the component that meets them. The full cross-check, including the "Avoid" list and the design brief, is in [screens.md](screens.md#master-specification-13-and-design-brief-cross-check).

| §13 requirement | Component |
| --- | --- |
| Light and dark themes. | Theme switch; tokens in both themes |
| Responsive navigation. | Dashboard sidebar, Dashboard top bar, Mobile navigation drawer, Storefront header |
| Collapsible sidebar. | Dashboard sidebar |
| Mobile drawer. | Mobile navigation drawer |
| Searchable navigation. | Navigation search |
| Command menu. | Command menu |
| Breadcrumbs. | Breadcrumbs |
| Consistent spacing. | Page layout; customisations (no arbitrary values) |
| Consistent button hierarchy. | Button (four variants) |
| Consistent forms. | Form field wrapper and the Forms table |
| Accessible dialogs. | Dialog, Confirmation dialog, Sheet |
| Toast notifications. | Toast |
| Loading skeletons. | Skeleton |
| Empty states. | Empty state |
| Error states. | Inline banner, Error page, field errors |
| Confirmation dialogs. | Confirmation dialog |
| Subtle transitions. | Customisations (motion tokens only) |
| Keyboard accessibility. | [Keyboard accessibility](#keyboard-accessibility) and the notes in every row |

## Open items

- [ ] Pick the chart approach (small hand-rolled SVG, as in the mockups, or a library) in Phase 2 against the 150 KB storefront JS budget; charts are dashboard-only, so the budget is less tight there.
- [ ] Pick the rich-text editor in Phase 2; it must output only the allowed marks.
- [ ] Decide whether `/dev/ui` is enough for component review or Storybook is worth adding.
