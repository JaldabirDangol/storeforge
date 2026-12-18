"""Build the Phase 1 mockups and screenshot them in a real Chromium engine (Qt WebEngine).

usage: python3 build.py [product|orders|overview ...]   (no argument = all three)
Writes ../<name>.html and ../screenshots/<name>-<width>[-dark].png
Needs: pip install PyQt6 PyQt6-WebEngine, plus libegl1 libnss3 etc. on Linux.
"""
import os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import overview, orders, product
OUT = os.path.dirname(HERE)
SHOTS = os.path.join(OUT, 'screenshots')
os.makedirs(SHOTS, exist_ok=True)
PAGES = {
    'product':  ('product-page.html', product.build),
    'orders':   ('orders.html', orders.build),
    'overview': ('dashboard-overview.html', overview.build),
}
# Each page is checked at phone and laptop widths, light and dark. 'full' = whole page height.
SIZES = {
    'product':  [(390, 'full'), (1280, 'full')],
    'orders':   [(390, 'full'), (1440, 900)],
    'overview': [(390, 'full'), (1440, 'full')],
}
only = sys.argv[1:] or list(PAGES)
jobs = []
for key in only:
    fname, fn = PAGES[key]
    path = os.path.join(OUT, fname)
    open(path, 'w').write(fn())
    base = fname[:-5]
    for w, h in SIZES[key]:
        for dark in (False, True):
            png = os.path.join(SHOTS, f'{base}-{w}{"-dark" if dark else ""}.png')
            jobs.append('|'.join([png, path, str(w), str(h)] + (['dark'] if dark else [])))
r = subprocess.run([sys.executable, os.path.join(HERE, 'render.py'), *jobs], capture_output=True, text=True, timeout=600)
for line in r.stdout.splitlines():
    png, info = line.split(' ', 1)
    print(os.path.relpath(png, OUT), info)
