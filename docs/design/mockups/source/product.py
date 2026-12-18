from common import icon, npr, page

# Merchant brand colour (sample): the theme engine derives these from one picked colour.
# Light: white text on --m passes 4.5:1. Dark: lightness raised until near-black text passes.
# --brand is the merchant's original colour, kept for the promo bar and logo mark in both themes.
M = """
:root{--brand:oklch(0.42 0.11 35);--on-brand:oklch(0.99 0 0);
  --m:oklch(0.42 0.11 35);--m-hover:oklch(0.37 0.11 35);--m-subtle:oklch(0.95 0.02 40);--on-m:oklch(0.99 0 0);
  --photo:oklch(0.93 0.012 70)}
[data-theme="dark"]{--m:oklch(0.70 0.12 37);--m-hover:oklch(0.75 0.11 37);--m-subtle:oklch(0.29 0.045 35);--on-m:oklch(0.17 0.01 35)}
"""

# Woven-diamond logo mark (sample merchant logo).
MARK = ('<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" '
        'stroke-linejoin="round" aria-hidden="true"><path d="M12 2.5 21.5 12 12 21.5 2.5 12z"/>'
        '<path d="M12 8.2 15.8 12 12 15.8 8.2 12z" fill="currentColor" stroke="none"/>'
        '<path d="M2.5 12h3M18.5 12h3" stroke-linecap="round"/></svg>')

# Wallet icon for the payment row, so the cash icon is used only on the COD chip.
WALLET = ('<svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" '
          'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7.5V18a2 2 0 0 0 2 2h14V9H6a2 2 0 0 1-2-2 2 2 0 0 1 2-2h11v4"/>'
          '<circle cx="16" cy="14.5" r="1.2" fill="currentColor" stroke="none"/></svg>')

MINUS = ('<svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" '
         'stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>')

TICK = '<span class="tick" aria-hidden="true">' + icon('check', 12, 3) + '</span>'

CSS = M + """
body{background:var(--surface);font-size:16px;line-height:24px}
button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer}
.promo{background:var(--brand);color:var(--on-brand);font-size:13px;line-height:18px;text-align:center;padding:7px 16px}
.hdr{border-bottom:1px solid var(--border)}
.hdr-in{display:flex;align-items:center;gap:4px;height:56px;padding:0 6px;max-width:1240px;margin:0 auto}
.ib{width:44px;height:44px;display:inline-flex;align-items:center;justify-content:center;border-radius:10px;color:var(--text-primary);flex:none;position:relative}
.brand{white-space:nowrap;font-weight:650;font-size:17px;letter-spacing:-0.01em;display:flex;align-items:center;gap:9px;color:var(--text-primary);padding:0 4px}
.mark{width:28px;height:28px;border-radius:7px;background:var(--brand);color:var(--on-brand);display:flex;align-items:center;justify-content:center;flex:none}
.cats{display:none}
.icons{margin-left:auto;display:flex;align-items:center}
.ib i{position:absolute;top:5px;right:3px;background:var(--m);color:var(--on-m);font:600 10px/16px Inter,sans-serif;font-style:normal;min-width:16px;height:16px;border-radius:8px;text-align:center}
.wrap{max-width:1240px;margin:0 auto}
.crumbs{font-size:13px;line-height:18px;color:var(--text-secondary);padding:10px 16px}
.crumbs a{color:var(--text-secondary)}
.crumbs span{color:var(--text-muted);margin:0 6px}
.gal{position:relative}
.gal .main{aspect-ratio:1/1;width:100%;background:var(--photo);overflow:hidden;position:relative}
.gal .main svg{display:block;width:100%;height:100%}
.counter{position:absolute;right:12px;bottom:12px;background:oklch(0.22 0.01 250 / 0.72);color:#fff;font-size:12px;line-height:16px;padding:3px 8px;border-radius:999px}
.illus{position:absolute;left:12px;bottom:12px;font-size:11px;line-height:16px;color:oklch(0.35 0.02 40);background:oklch(0.98 0.01 60 / 0.88);padding:2px 7px;border-radius:999px}
.dots{display:flex;gap:6px;justify-content:center;padding:10px 0 0}
.dots i{width:6px;height:6px;border-radius:50%;background:var(--border-strong)}
.dots i.on{background:var(--text-primary);width:18px;border-radius:3px}
.thumbs{display:none}
.info{padding:14px 16px 112px}
h1{font-size:30px;line-height:36px;font-weight:600;letter-spacing:-0.015em;margin:0}
.price{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;margin:12px 0 0}
.price b{font-size:26px;line-height:32px;font-weight:650;letter-spacing:-0.01em}
.price s{color:var(--text-muted);font-size:16px}
.save{height:24px;padding:0 9px;border-radius:999px;font-size:13px;line-height:24px;font-weight:600;background:var(--success-subtle);color:var(--success)}
.tax{font-size:13px;line-height:18px;color:var(--text-secondary);margin-top:2px}
.deliv{margin-top:14px;border:1px solid var(--border);border-radius:12px;background:var(--surface)}
.deliv .row{display:flex;align-items:flex-start;gap:12px;padding:12px 14px;font-size:14px;line-height:20px}
.deliv .row + .row{border-top:1px solid var(--border)}
.deliv .ic{flex:none;margin-top:1px;color:var(--text-secondary)}
.deliv .chip .ic{margin-top:0;color:inherit}
.deliv .t{flex:1;min-width:0}
.deliv b{font-weight:600}
.deliv .s{display:block;color:var(--text-secondary);font-size:13px;line-height:18px}
.deliv b + .s{margin-top:1px}
.chg{flex:none;display:inline-flex;align-items:center;height:44px;padding:0 8px;margin:-12px -8px -12px 0;font-size:14px;font-weight:550;color:var(--m);text-decoration:underline;text-underline-offset:3px;text-decoration-thickness:1px}
.chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.chip{white-space:nowrap;display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:999px;font-size:13px;font-weight:500;border:1px solid var(--border-strong);color:var(--text-primary)}
.chip.cod{background:var(--m-subtle);border-color:transparent;color:var(--m)}
.opt{margin-top:20px}
.lab{display:flex;align-items:center;justify-content:space-between;font-size:14px;line-height:20px;margin-bottom:8px;min-height:20px}
.lab b{font-weight:600}
.lab span{color:var(--text-secondary)}
.lab a{display:inline-flex;align-items:center;height:44px;margin:-12px 0;font-size:14px;font-weight:500;color:var(--m);text-decoration:underline;text-underline-offset:3px;text-decoration-thickness:1px}
.vgrid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.vb{position:relative;display:flex;align-items:center;gap:10px;min-height:52px;padding:7px 12px;border:1px solid var(--border-strong);border-radius:10px;text-align:left;font-size:14px;line-height:20px;background:var(--surface)}
.vb small{display:block;color:var(--text-secondary);font-size:12px;line-height:16px}
.vb.on{border:2px solid var(--text-primary);padding:6px 11px}
.vb.out{border-style:dashed;color:var(--text-muted)}
.vb.out small{color:var(--text-muted)}
.sw{width:24px;height:24px;border-radius:50%;flex:none;box-shadow:inset 0 0 0 1px oklch(0 0 0 / 0.12)}
.vb.out .sw{opacity:.5}
.tick{position:absolute;top:-7px;right:-7px;width:20px;height:20px;border-radius:50%;background:var(--text-primary);color:var(--surface);display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 2px var(--surface)}
.vb.sz{flex-direction:column;align-items:flex-start;justify-content:center;gap:0}
.stock{font-size:13px;line-height:18px;color:var(--warning);margin-top:10px;font-weight:550}
.buy{display:flex;gap:10px;margin-top:20px}
.qty{display:flex;align-items:center;border:1px solid var(--border-strong);border-radius:10px;height:52px;flex:none;padding:0 3px}
.qty button{width:44px;height:44px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:20px;color:var(--text-primary)}
.qty b{width:24px;text-align:center;font-weight:550}
.btn-m{flex:1;height:52px;border-radius:10px;background:var(--m);color:var(--on-m);font-weight:600;font-size:16px;display:flex;align-items:center;justify-content:center;gap:8px;border:0;white-space:nowrap}
.l-d{display:none}
.ret{display:flex;gap:10px;align-items:flex-start;margin-top:12px;font-size:13px;line-height:18px;color:var(--text-secondary)}
.ret .ic{flex:none;color:var(--text-secondary)}
.ret b{color:var(--text-primary);font-weight:600}
.acc{margin-top:24px;border-top:1px solid var(--border)}
.acc .it{border-bottom:1px solid var(--border)}
.acc .hd{display:flex;width:100%;justify-content:space-between;align-items:center;min-height:52px;font-weight:550;font-size:15px;text-align:left}
.acc .hd .ic{color:var(--text-muted)}
.acc p{margin:0 0 16px;font-size:15px;line-height:24px;color:var(--text-secondary);max-width:62ch}
.sticky{position:fixed;left:0;right:0;bottom:0;background:var(--surface);border-top:1px solid var(--border);padding:10px 16px 14px;display:flex;align-items:center;gap:14px;box-shadow:0 -8px 24px rgba(24,28,36,0.07);z-index:5}
.sticky .p{font-size:13px;line-height:18px;color:var(--text-secondary);white-space:nowrap}
.sticky .p b{display:block;font-size:17px;line-height:22px;color:var(--text-primary);font-weight:650}
.sticky .btn-m{max-width:220px;margin-left:auto}
.sample-flag{bottom:auto;top:154px;right:10px}
[data-theme="dark"] .sw.charcoal{box-shadow:0 0 0 1.5px oklch(0.72 0.005 250)}
[data-theme="dark"] .vb.out .sw{opacity:.85}
[data-theme="dark"] .sticky{box-shadow:0 -1px 0 var(--border), 0 -10px 28px rgba(0,0,0,0.55)}
"""

DESK = """
  .menu{display:none}
  .hdr-in{height:64px;padding:0 32px;gap:40px}
  .brand{padding:0}
  .cats{display:flex;align-self:stretch;gap:28px;font-size:14px;font-weight:500;white-space:nowrap}
  .cats a{display:flex;align-items:center;color:var(--text-secondary);border-bottom:2px solid transparent;padding-top:2px}
  .cats a.on{color:var(--text-primary);border-bottom-color:var(--m)}
  .icons{margin-right:-10px}
  .crumbs{padding:16px 32px}
  .pdp{display:grid;grid-template-columns:72px minmax(0,1fr) 420px;gap:0 32px;padding:0 32px 72px;align-items:start}
  .thumbs{display:flex;flex-direction:column;gap:12px;position:sticky;top:24px;padding-top:2px}
  .thumbs i{display:block;width:72px;height:72px;border-radius:8px;overflow:hidden;box-shadow:inset 0 0 0 1px var(--border)}
  .thumbs i.on{outline:2px solid var(--text-primary);outline-offset:2px}
  .thumbs svg{width:100%;height:100%;display:block}
  .gal{position:sticky;top:24px}
  .gal .main{border-radius:12px}
  .dots{display:none}
  .info{padding:0 0 32px}
  h1{font-size:38px;line-height:44px;letter-spacing:-0.02em}
  .price{margin-top:14px}
  .price b{font-size:28px;line-height:34px}
  .sticky{display:none}
  .l-m{display:none} .l-d{display:inline}
  .sample-flag{top:auto;bottom:10px}
"""


def shawl_svg(uid, base='oklch(0.42 0.11 35)', dark='oklch(0.22 0.03 30)', light='oklch(0.93 0.02 75)',
              gold='oklch(0.74 0.12 75)', w=600, h=600, crop=None):
    """A drawn illustration of folded dhaka cloth, standing in for product photography.
    uid keeps each SVG's pattern and gradient ids unique, so a hidden copy never supplies the fill."""
    vb = crop or f'0 0 {w} {h}'
    dk, fold = f'dk-{uid}', f'fold-{uid}'
    return f'''<svg viewBox="{vb}" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Illustration of a folded dhaka shawl">
<defs>
 <pattern id="{dk}" width="48" height="48" patternUnits="userSpaceOnUse" patternTransform="rotate(-8)">
  <rect width="48" height="48" fill="{base}"/>
  <path d="M0 24 12 12 24 24 36 12 48 24" stroke="{dark}" stroke-width="4" fill="none"/>
  <path d="M24 4 30 10 24 16 18 10z" fill="{light}"/>
  <path d="M0 40h48" stroke="{gold}" stroke-width="3"/>
  <path d="M0 44h48" stroke="{dark}" stroke-width="2"/>
  <circle cx="6" cy="34" r="2" fill="{light}"/><circle cx="30" cy="34" r="2" fill="{light}"/>
 </pattern>
 <linearGradient id="{fold}" x1="0" y1="0" x2="1" y2="0">
  <stop offset="0" stop-color="#000" stop-opacity="0.18"/><stop offset="0.35" stop-color="#000" stop-opacity="0"/>
  <stop offset="0.7" stop-color="#fff" stop-opacity="0.08"/><stop offset="1" stop-color="#000" stop-opacity="0.22"/>
 </linearGradient>
</defs>
<rect width="{w}" height="{h}" fill="oklch(0.93 0.012 70)"/>
<ellipse cx="{w*0.5}" cy="{h*0.83}" rx="{w*0.36}" ry="{h*0.05}" fill="oklch(0.3 0.02 60)" opacity="0.18"/>
<path d="M{w*0.17} {h*0.26} L{w*0.83} {h*0.22} L{w*0.86} {h*0.78} L{w*0.14} {h*0.82} Z" fill="url(#{dk})"/>
<path d="M{w*0.17} {h*0.26} L{w*0.83} {h*0.22} L{w*0.86} {h*0.78} L{w*0.14} {h*0.82} Z" fill="url(#{fold})"/>
<path d="M{w*0.14} {h*0.82} L{w*0.86} {h*0.78} L{w*0.86} {h*0.80} L{w*0.14} {h*0.845} Z" fill="{light}"/>
<g stroke="{light}" stroke-width="2">{''.join(f'<path d="M{w*0.16+i*w*0.034:.0f} {h*0.845-i*h*0.0021:.0f}v{h*0.035:.0f}"/>' for i in range(21))}</g>
</svg>'''


RED = ('oklch(0.42 0.11 35)', 'oklch(0.22 0.03 30)', 'oklch(0.93 0.02 75)', 'oklch(0.74 0.12 75)')
THUMBS = [
    RED,
    RED + (600, 600, '150 150 300 300'),
    ('oklch(0.40 0.08 265)', 'oklch(0.20 0.03 265)', 'oklch(0.93 0.02 75)', 'oklch(0.74 0.12 75)'),
    ('oklch(0.70 0.14 65)', 'oklch(0.30 0.05 40)', 'oklch(0.96 0.02 80)', 'oklch(0.45 0.11 35)'),
    RED + (600, 600, '60 360 300 220'),
]

COLOURS = [  # name, swatch, state
    ('Madder red', 'oklch(0.42 0.11 35)', 'on'),
    ('Indigo', 'oklch(0.40 0.08 265)', ''),
    ('Marigold', 'oklch(0.70 0.14 65)', ''),
    ('Charcoal', 'oklch(0.25 0.01 250)', 'out'),
]


def colour_btn(name, swatch, state):
    extra = ' charcoal' if name == 'Charcoal' else ''
    sub = '<small>Sold out</small>' if state == 'out' else ''
    attrs = {'on': ' aria-pressed="true"', 'out': ' aria-disabled="true"'}.get(state, ' aria-pressed="false"')
    return (f'<button class="vb {state}"{attrs}><span class="sw{extra}" style="background-color:{swatch}"></span>'
            f'<span>{name}{sub}</span>{TICK if state == "on" else ""}</button>')


def size_btn(name, dims, on):
    return (f'<button class="vb sz{" on" if on else ""}" aria-pressed="{"true" if on else "false"}">{name}'
            f'<small class="num">{dims}</small>{TICK if on else ""}</button>')


def acc_item(title, body=None):
    if body:
        return f'<div class="it"><button class="hd" aria-expanded="true">{title}{MINUS}</button>{body}</div>'
    return f'<div class="it"><button class="hd" aria-expanded="false">{title}{icon("plus", 18)}</button></div>'


def body(mobile=True):
    thumbs = ''.join(f'<i class="{"on" if i == 0 else ""}">{shawl_svg(f"t{i}", *c)}</i>' for i, c in enumerate(THUMBS))
    price = npr(3450)
    desc = ('<p>Woven on a pit loom in Tehrathum from mercerised cotton, with the dhaka pattern built into the cloth '
            'rather than printed on it. Each shawl takes about four days to weave, so the motif sits a little differently on every piece.</p>')
    return f'''
<div class="promo">Cash on delivery across Nepal. Free delivery inside the valley on orders over {npr(5000)}.</div>
<header class="hdr"><div class="hdr-in">
 <button class="ib menu" aria-label="Menu">{icon('menu', 22)}</button>
 <a class="brand" href="#"><span class="mark">{MARK}</span>Himal Thread Co.</a>
 <nav class="cats"><a class="on" href="#" aria-current="page">Shawls</a><a href="#">Topi</a><a href="#">Bags</a><a href="#">Home textiles</a><a href="#">Gifts</a></nav>
 <div class="icons"><button class="ib" aria-label="Search">{icon('search', 22)}</button><button class="ib" aria-label="Bag, 1 item">{icon('bag', 22)}<i class="num">1</i></button></div>
</div></header>
<div class="wrap">
<nav class="crumbs"><a href="#">Shawls</a><span>/</span><a href="#">Dhaka</a><span>/</span>Hand-loomed Dhaka shawl</nav>
<div class="pdp">
 <div class="thumbs">{thumbs}</div>
 <div class="gal"><div class="main">{shawl_svg('main')}<span class="illus">Drawn placeholder, not a product photo</span><span class="counter num">1 / 5</span></div>
  <div class="dots"><i class="on"></i><i></i><i></i><i></i><i></i></div></div>
 <div class="info">
  <h1>Hand-loomed Dhaka shawl</h1>
  <div class="price num"><b>{price}</b><s>{npr(3900)}</s><span class="save">Save {npr(450)}</span></div>
  <div class="tax">Includes VAT.</div>
  <div class="deliv">
   <div class="row">{icon('truck', 18)}<div class="t"><b class="num">Delivery to Kathmandu: {npr(100)}</b><span class="s">Arrives Fri 19 to Sat 20 December.</span><span class="s">Order by 2&nbsp;PM to ship today.</span></div><a class="chg" href="#">Change</a></div>
   <div class="row">{WALLET}<div class="t"><b>Pay when it arrives, or by bank transfer</b>
    <div class="chips"><span class="chip cod">{icon('cash', 16)}Cash on delivery</span><span class="chip">{icon('bank', 16)}Bank transfer</span></div></div></div>
  </div>
  <div class="opt"><div class="lab"><div><b>Colour:</b> <span>Madder red</span></div></div>
   <div class="vgrid">{''.join(colour_btn(*c) for c in COLOURS)}</div></div>
  <div class="opt"><div class="lab"><div><b>Size:</b> <span>Wide</span></div><a href="#">Size guide</a></div>
   <div class="vgrid">{size_btn('Standard', '70 × 180 cm', False)}{size_btn('Wide', '90 × 200 cm', True)}</div>
   <div class="stock num">Only 3 left in Wide</div></div>
  <div class="buy"><div class="qty"><button aria-label="Decrease quantity">−</button><b class="num">1</b><button aria-label="Increase quantity">+</button></div>
   <a class="btn-m" href="#">{icon('bag', 18)}<span class="l-m">Add to bag</span><span class="l-d num">Add to bag, {price}</span></a></div>
  <div class="ret">{icon('return', 18)}<span><b>7-day returns.</b> Unused, with tags. Free pickup inside the valley.</span></div>
  <div class="acc">{acc_item('Description', desc)}{acc_item('Materials and care')}{acc_item('Delivery outside the valley')}</div>
 </div>
</div></div>
<div class="sticky"><div class="p">Wide, Madder red<b class="num">{price}</b></div><a class="btn-m" href="#">{icon('bag', 18)}Add to bag</a></div>
<div class="sample-flag">Mockup with sample data</div>'''


def build():
    return product(1280, 800, 'file')


def product(w, h, mode):
    # mode: 'file' = responsive HTML (media query), 'mobile' / 'desktop' = fixed render for the PDF renderer
    css = CSS + ('@media (min-width:1024px){' + DESK + '}' if mode == 'file' else DESK if mode == 'desktop' else '')
    return page('Product page, storefront mockup', css, body(mode != 'desktop'), w, h)
