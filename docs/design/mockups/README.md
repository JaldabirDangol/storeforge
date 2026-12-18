# Phase 1 mockups (browser-checked)

Three static mockups with sample data only: `product-page.html` (storefront), `orders.html` and `dashboard-overview.html` (seller dashboard). Each is one responsive HTML file; add `?theme=dark` for the dark theme.

Screenshots in `screenshots/` were taken in a real Chromium engine (Qt WebEngine 6) at phone width (390) and laptop width (1280 for the product page, 1440 for the dashboard), light and dark. None of the pages scrolls sideways at either width.

Rebuild: `pip install PyQt6 PyQt6-WebEngine` (Linux also needs libegl1, libnss3 and friends), then `cd /tmp && python3 source/build.py [product|orders|overview]` with the full path to build.py.

- `source/common.py`: design tokens from section 10 of the architecture proposal, icons, NPR formatting.
- `source/shell.py`: dashboard sidebar (desktop), top bar and drawer (below 1024px), bottom tab bar (below 640px).
- `source/overview.py`, `source/orders.py`, `source/product.py`: one page each.
- `source/render.py`: the Chromium screenshot script.
