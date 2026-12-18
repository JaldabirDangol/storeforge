import os, subprocess, sys
sys.path.insert(0, '/tmp/mk')
import dashboard, product
from weasyprint import HTML
OUT = '/mnt/project-files/phase0-review/design-research/mockups'
os.makedirs(OUT, exist_ok=True)
files = {
  'dashboard-overview.html': dashboard.overview(None),
  'orders.html': dashboard.orders(None),
  'product-page.html': product.product(1280, 800, 'file'),
}
for n, h in files.items():
    open(f'{OUT}/{n}', 'w').write(h)
import re
PAL = {
 None:   dict(sec='oklch(0.45 0.010 250)', pri='oklch(0.22 0.010 250)', acc='oklch(0.50 0.10 210)', on='oklch(0.99 0 0)', warn='oklch(0.55 0.13 70)', muted='oklch(0.54 0.010 250)'),
 'dark': dict(sec='oklch(0.75 0.008 250)', pri='oklch(0.96 0.004 250)', acc='oklch(0.72 0.11 210)', on='oklch(0.17 0.01 250)', warn='oklch(0.80 0.13 80)', muted='oklch(0.62 0.008 250)'),
}
def recolor(h, theme=None, merchant=False):
    """WeasyPrint draws SVG currentColor as black, so give icons literal colors for the PNG renders only."""
    p = PAL[theme]
    def sub(pattern, color):
        nonlocal h
        h = re.sub(pattern, lambda m: m.group(0).replace('stroke="currentColor"', f'stroke="{color}"'), h, flags=re.S)
    sub(r'class="btn btn-primary".*?</a>', p['on'])
    sub(r'class="cb on">.*?</span>', p['on'])
    sub(r'class="btn-m".*?</a>', 'oklch(0.99 0 0)')
    sub(r'<a class="on" href="#">.*?</a>', p['acc'])
    sub(r'class="collect">.*?</div>', p['warn'])
    sub(r'class="cod">.*?</span>', 'oklch(0.42 0.11 35)')
    sub(r'class="(?:hdr|icons|bagc|brand)[^"]*">.*?</header>', p['pri'])
    sub(r'class="chip[^"]*">.*?</span>', p['muted'])
    return h.replace('stroke="currentColor"', f'stroke="{p["sec"]}"')

renders = {
  'dashboard-overview-1440': recolor(dashboard.overview(None)),
  'dashboard-overview-dark-1440': recolor(dashboard.overview('dark'), 'dark'),
  'orders-1440': recolor(dashboard.orders(None)),
  'product-page-390': recolor(product.product(390, 844, 'mobile')),
  'product-page-390-full': recolor(product.product(390, 1330, 'mobile')),
  'product-page-1280': recolor(product.product(1280, 800, 'desktop')),
}
only = sys.argv[1:]
for n, h in renders.items():
    if only and n not in only: continue
    pdf = f'/tmp/mk/{n}.pdf'
    HTML(string=h, base_url=OUT).write_pdf(pdf)
    subprocess.run(['pdftoppm', '-r', '96', '-png', '-singlefile', '-f', '1', '-l', '1', pdf, f'{OUT}/{n}'], check=True)
    print(n, 'ok')
