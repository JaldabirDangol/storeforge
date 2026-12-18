# Design reference notes (Phase 0, issue 6)

Viewed on 17 December 2026 in a cloud browser, signed out, with the most private cookie choice. Screenshots are in `screens/`. These are notes on patterns, not designs to copy.

| Site | Status | Pages viewed |
|---|---|---|
| Awwwards | Loaded | awwwards.com/websites/e-commerce/, the Keanis site page and its inspiration elements, the 44º North Vodka product-detail element, Bécane Paris mobile product page |
| Dribbble | Blocked | dribbble.com answered with a rate-limit page for the day. Nothing viewed. |
| Behance | Loaded | Search "ecommerce admin dashboard" (10,000+ results), Wandr's "Fanatics: 7 Platforms, 1 Design System" project |
| Mobbin | Partly loaded | Public web category pages: admin dashboard (Okta, Clerk, Dropbox admin console, Confluence) and filter and sort (Databricks, Front, Uptime). Deeper browsing asks for sign-in, which I did not do. |
| Godly | Loaded via redirect | godly.website redirects to recent.design. Websites listing with the Ecommerce filter and the SaaS filter. |
| Refero | Partly loaded | Home page, Dashboard page type for web apps (6 of 1,731 screens visible; the rest need sign-in), Product details previews on the home page |

## Awwwards
- Seen: award-listed shop sites. Product pages lead with large photography and big type; Bécane's mobile page puts colour thumbnails right under the image.
- Lessons: put the variant choice near the top on mobile; trust marks (delivery, returns) read best as small stamps beside the price, not as a banner.
- Do not copy: brand art direction, full-bleed brand colour, scroll animation. A small Nepali shop cannot supply that photography.

## Dribbble
- Blocked by a rate limit. No notes.

## Behance
- Seen: the search grid is mostly concept shots: dark dashboards, gradient KPI cards, invented numbers. The Fanatics case study describes one system (Ant Design base, Figma plus Storybook, five page templates, named owners) across seven platforms, with dense data tables.
- Lessons: one documented token set with an owner beats per-screen styling; admin tables can be dense when rows stay readable.
- Do not copy: the presentation styling of concept shots, fake KPI tiles, glow and gradient decoration.

## Mobbin
- Seen: real product screens. Okta, Dropbox and Confluence use plain left navigation, small stat blocks with a delta and its time range, and task lists. Databricks shows filters as removable chips plus a date-range popover with presets (past hour, past 24 hours, past week, yesterday). Uptime's dark overview pairs a metric strip with an incident table.
- Lessons: filters as chips with a popover; date presets before a calendar; dark mode designed as an equal theme, not inverted colours.
- Do not copy: any product's layout as a whole.

## Godly (recent.design)
- Seen: Ecommerce filter (Shopify Editions, shopify.design, Bécane Paris, Icebug, Silo, Vitra Office Chair Finder, Resident, Basic Geometry, Fidèle); SaaS filter (X Advertising, Interfere, AuthKit, Mixpanel), all marketing sites.
- Lessons: shop sites keep chrome quiet and let product images carry colour. Almost no admin interface material here.
- Do not copy: marketing-site hero treatments; they don't apply to a seller dashboard.

## Refero
- Seen: Mercury dashboard screens (calm white canvas, one large balance, a simple line chart), Runey (dark), Fingerprint, Peerlist. Product-details previews from Apple (model, size and finish pickers as large bordered buttons), MoMA, Epic Games, DJI.
- Lessons: one headline figure per card and a plain line chart; variant pickers as large bordered buttons that show the selected state clearly.
- Do not copy: Apple's or Mercury's layouts.
