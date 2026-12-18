# Design research and mockups

> Part of the Phase 0 architecture approved by the owner on 17 December 2026. Source: the Phase 0 architecture proposal (full copy in `docs/_source/phase0-architecture-proposal.md`).

#### Issue 6: design research and mockups

I opened five of the six galleries without signing in and built three static mockups from the section 10 design system; Dribbble was blocked. The mockups are pictures to react to, not product code.

**Problem.** The first draft set the design rules from written guidance only and left gallery research for Phase 1, so you had nothing to look at before approving the look of the product.

**What I viewed.** All pages were opened on 17 December 2026 in a cloud browser, signed out, with the most private cookie choice.

| Site | Pages viewed | Status | Lessons for this product |
| --- | --- | --- | --- |
| [Awwwards](https://www.awwwards.com/websites/e-commerce/) | E-commerce listing; Keanis; the 44º North product-detail element; Bécane Paris mobile product page | Loaded | Put the colour choice right under the image on mobile; show delivery and returns as small marks beside the price |
| Dribbble | None | Blocked: a rate-limit page for the day | None |
| [Behance](https://www.behance.net/) | Search for “ecommerce admin dashboard”; Wandr’s Fanatics design-system case study | Loaded | One token set with named owners; dense tables stay readable. Most search results were concept shots with invented figures |
| [Mobbin](https://mobbin.com/) | Public web category pages for admin dashboards (Okta, Clerk, Dropbox, Confluence) and filtering (Databricks, Front, Uptime) | Partly: deeper pages need sign-in | Task lists and small figures with a change and its period; filters as chips with date presets; a dark theme designed on its own |
| [Godly](https://godly.website/) | Redirects to recent.design; its Ecommerce and SaaS filters | Loaded | Shop sites keep the frame quiet and let product images bring the colour; no admin screens here |
| [Refero](https://refero.design/) | Home page; Dashboard screens for web apps; product-details previews | Partly: 6 of 1,731 dashboard screens visible without sign-in | One headline figure and a plain line chart (Mercury); variant pickers as large bordered buttons (Apple) |

Per-site notes are in `/mnt/project-files/phase0-review/design-research/reference-notes.md`, and 11 screenshots are in its `screens/` folder. Two of them follow.

[Image: Mobbin filtering pages: Databricks, Front, Uptime (`phase0-review/design-research/screens/mobbin-02-filter-sort.png`)](../../phase0-review/design-research/screens/mobbin-02-filter-sort.png)

Mobbin, filtering pages: chips, a popover, a dark overview and date presets.

[Image: Refero product-details previews (`phase0-review/design-research/screens/refero-02-product-details.png`)](../../phase0-review/design-research/screens/refero-02-product-details.png)

Refero, product-details previews: Apple’s model and size pickers as bordered buttons.

**Lessons.** Real admin products open on what needs doing, so the overview keeps “Needs attention” first and the four figures beside it. Filters work as removable chips, which the orders mockup uses. Shop pages that work on a phone show the variant choice and the price before anything else, and sizes read best as buttons. I left out what the concept shots lean on: gradient tiles, glow, invented charts, and award-site art direction that a small Nepali shop cannot supply photography for.

**Mockups.** All three use the sample shop Himal Thread Co. with made-up Nepali names, districts and NPR amounts, and every image is marked as sample data. The product images are drawn placeholders, not photographs. Each mockup is one HTML file with inline CSS and Inter from Google Fonts, in `/mnt/project-files/phase0-review/design-research/mockups/` (`dashboard-overview.html`, `orders.html`, `product-page.html`; open the overview with `?theme=dark` for the dark theme).

The PNGs were not rendered with Playwright. This environment blocks the Chromium download, and auto mode refused my attempt to lift that block, so it needs your approval. I rendered with WeasyPrint, an HTML-to-PDF engine, then converted to PNG. It runs no JavaScript and draws SVG `currentColor` as black, so the render script sets icon colours directly; the HTML files keep `currentColor`. I have not yet checked the HTML files in a real browser.

Dashboard overview, 1440 × 900, light theme: “Needs attention” leads, then revenue, orders, average order and cash still to collect.

[Image: Dashboard overview mockup, light theme (`phase0-review/design-research/mockups/dashboard-overview-1440.png`)](../../phase0-review/design-research/mockups/dashboard-overview-1440.png)

The same overview in the dark theme.

[Image: Dashboard overview mockup, dark theme (`phase0-review/design-research/mockups/dashboard-overview-dark-1440.png`)](../../phase0-review/design-research/mockups/dashboard-overview-dark-1440.png)

Orders, 1440 × 900: the Unfulfilled view with three orders selected for bulk packing and order #1042 open in the side sheet.

[Image: Orders page mockup with side sheet (`phase0-review/design-research/mockups/orders-1440.png`)](../../phase0-review/design-research/mockups/orders-1440.png)

Product page, 390 × 844: the first phone screen, with the cash-on-delivery badge, colour picker and sticky Add to bag.

[Image: Product page mockup, phone, first screen (`phase0-review/design-research/mockups/product-page-390.png`)](../../phase0-review/design-research/mockups/product-page-390.png)

Product page on a phone, full length: size buttons, the low-stock line, the delivery estimate for Kathmandu and returns.

[Image: Product page mockup, phone, full length (`phase0-review/design-research/mockups/product-page-390-full.png`)](../../phase0-review/design-research/mockups/product-page-390-full.png)

Product page, 1280 × 800: gallery on the left, choices and the delivery estimate on the right.

[Image: Product page mockup, desktop (`phase0-review/design-research/mockups/product-page-1280.png`)](../../phase0-review/design-research/mockups/product-page-1280.png)

**Trade-offs.** Static images cost a day and settle layout and tone, but they show no hover, focus, loading, empty or error states. Placeholders hide how real merchant photos sit next to the merchant colour. Mobbin and Refero showed only public pages; a paid account would show more flows, which I don’t think approval needs.

**Next steps.**

- [ ] Review the six images and say what to change.
- [ ] Approve the Playwright browser download so the HTML can be checked in Chromium, or open the HTML files yourself.
- [ ] Mock checkout with Nepal address fields, the empty and error states, and Nepali text in Noto Sans Devanagari before Phase 1 builds those screens.

Updated mockups (Phase 1) are in [design/mockups/](mockups/) — see [design/mockups/README.md](mockups/README.md).
