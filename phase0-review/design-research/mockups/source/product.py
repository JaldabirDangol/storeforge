from common import icon, npr, page

# Merchant brand color (sample): the theme engine would derive these from one picked color.
M = """
:root{--m:oklch(0.42 0.11 35);--m-hover:oklch(0.37 0.11 35);--m-subtle:oklch(0.95 0.02 40);--on-m:oklch(0.99 0 0)}
"""

CSS = M + """
body{background:var(--surface);font-size:16px;line-height:24px}
.promo{background:var(--m);color:var(--on-m);font-size:13px;line-height:18px;text-align:center;padding:7px 16px}
.hdr{display:flex;align-items:center;gap:14px;height:56px;padding:0 16px;border-bottom:1px solid var(--border)}
.hdr .brand{white-space:nowrap;font-weight:650;font-size:17px;letter-spacing:-0.01em;display:flex;align-items:center;gap:8px;color:var(--text-primary)}
.mark{width:26px;height:26px;border-radius:6px;background:var(--m);display:flex;align-items:center;justify-content:center}
.hdr .cats{display:none}
.hdr .icons{margin-left:auto;display:flex;gap:18px;padding-right:10px;align-items:center;color:var(--text-primary)}
.bagc{position:relative}
.bagc i{position:absolute;top:-4px;right:-7px;background:var(--m);color:var(--on-m);font:600 10px/16px Inter,sans-serif;font-style:normal;min-width:16px;height:16px;border-radius:8px;text-align:center}
.wrap{max-width:1240px;margin:0 auto}
.crumbs{font-size:13px;line-height:18px;color:var(--text-secondary);padding:10px 16px}
.crumbs span{color:var(--text-muted);margin:0 6px}
.gal{position:relative}
.gal .main{aspect-ratio:1/1;width:100%;height:358px;background:oklch(0.94 0.01 60);overflow:hidden;position:relative}
.gal .main svg{display:block;width:100%;height:100%}
.counter{position:absolute;right:12px;bottom:12px;background:oklch(0.22 0.01 250 / 0.72);color:#fff;font-size:12px;line-height:16px;padding:3px 8px;border-radius:999px}
.illus{position:absolute;left:12px;bottom:12px;font-size:11px;line-height:16px;color:oklch(0.35 0.02 40);background:oklch(0.98 0.01 60 / 0.85);padding:2px 7px;border-radius:999px}
.dots{display:flex;gap:6px;justify-content:center;padding:10px 0 0}
.dots i{width:6px;height:6px;border-radius:50%;background:var(--border-strong)}
.dots i.on{background:var(--text-primary);width:18px;border-radius:3px}
.thumbs{display:none}
.info{padding:14px 16px 96px}
h1{font-size:24px;line-height:30px;font-weight:600;letter-spacing:-0.01em;margin:0 0 6px}
.rating{display:flex;align-items:center;gap:6px;font-size:13px;line-height:18px;color:var(--text-secondary)}
.rating .stars{display:flex;color:oklch(0.62 0.13 70)}
.price{display:flex;align-items:baseline;gap:10px;margin:12px 0 2px}
.price b{font-size:24px;line-height:32px;font-weight:600}
.price s{color:var(--text-muted);font-size:15px}
.price .save{font-size:13px;color:var(--success);font-weight:500}
.tax{font-size:13px;line-height:18px;color:var(--text-secondary)}
.pay{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0 4px}
.pay span{white-space:nowrap;display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:999px;font-size:13px;font-weight:500;border:1px solid var(--border)}
.pay .cod{background:var(--m-subtle);border-color:transparent;color:var(--m)}
.opt{margin-top:18px}
.opt .lab{font-size:14px;line-height:20px;margin-bottom:8px}
.opt .lab b{font-weight:600}
.opt .lab span{color:var(--text-secondary)}
.sw{display:flex;gap:10px}
.sw i{width:40px;height:40px;border-radius:50%;border:1px solid var(--border-strong);display:block;position:relative}
.sw i.on{box-shadow:0 0 0 2px var(--surface), 0 0 0 4px var(--text-primary)}
.sizes{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.size{border:1px solid var(--border-strong);border-radius:8px;padding:9px 12px;font-size:14px;line-height:20px}
.size small{display:block;color:var(--text-secondary);font-size:12px;line-height:16px}
.size.on{border:2px solid var(--text-primary);padding:8px 11px}
.stock{font-size:13px;color:var(--warning);margin-top:8px;font-weight:500}
.deliv{margin-top:18px;border:1px solid var(--border);border-radius:12px;overflow:hidden}
.deliv .row{display:flex;gap:12px;padding:12px 14px;font-size:14px;line-height:20px}
.deliv .row + .row{border-top:1px solid var(--border)}
.deliv .ic{flex:none;margin-top:2px;color:var(--text-secondary)}
.deliv b{font-weight:600}
.deliv .s{display:block;color:var(--text-secondary);font-size:13px;line-height:18px}
.deliv a{margin-left:auto;font-size:13px;font-weight:500;color:var(--m);white-space:nowrap}
.acc{margin-top:18px;border-top:1px solid var(--border)}
.acc div{display:flex;justify-content:space-between;align-items:center;height:52px;border-bottom:1px solid var(--border);font-weight:500;font-size:15px}
.acc .ic{color:var(--text-muted)}
.buy{display:none}
.sticky{position:fixed;left:0;right:0;bottom:0;background:var(--surface);border-top:1px solid var(--border);padding:10px 16px 14px;display:flex;align-items:center;gap:12px;box-shadow:0 -8px 24px rgba(24,28,36,0.06)}
.sticky .p{font-size:13px;line-height:18px;color:var(--text-secondary)}
.sticky .p b{display:block;font-size:17px;line-height:22px;color:var(--text-primary);font-weight:600}
.btn-m{flex:1;height:48px;border-radius:10px;background:var(--m);color:var(--on-m);font-weight:600;font-size:16px;display:flex;align-items:center;justify-content:center;gap:8px;border:0}
.btn-o{height:48px;width:48px;border-radius:10px;border:1px solid var(--border-strong);display:flex;align-items:center;justify-content:center;color:var(--text-primary)}
.sample-flag{bottom:auto;top:154px;right:10px}
"""

DESK = """
  .promo{font-size:13px}
  .hdr{height:64px;padding:0 32px;gap:32px}
  .hdr .cats{white-space:nowrap;display:flex;gap:24px;font-size:14px;font-weight:500;color:var(--text-secondary)}
  .hdr .cats a{color:var(--text-secondary)} .hdr .cats a.on{color:var(--text-primary)}
  .crumbs{padding:14px 32px}
  .pdp{display:grid;grid-template-columns:76px 1fr 440px;gap:20px 32px;padding:0 32px}
  .thumbs{display:flex;flex-direction:column;gap:10px}
  .thumbs i{display:block;width:76px;height:76px;border-radius:8px;overflow:hidden;border:1px solid var(--border)}
  .thumbs i.on{border:2px solid var(--text-primary)}
  .thumbs svg{width:100%;height:100%;display:block}
  .gal .main{height:560px;border-radius:12px}
  .dots{display:none}
  .info{padding:0 0 32px}
  h1{font-size:30px;line-height:36px}
  .sticky{display:none}
  .buy{display:flex;gap:10px;margin-top:18px}
  .qty{display:flex;align-items:center;border:1px solid var(--border-strong);border-radius:10px;height:48px}
  .qty span{width:40px;text-align:center;color:var(--text-secondary)} .qty b{width:28px;text-align:center;font-weight:500}
  .sample-flag{top:auto;bottom:10px}
"""

def shawl_svg(base='oklch(0.42 0.11 35)', dark='oklch(0.22 0.03 30)', light='oklch(0.93 0.02 75)', gold='oklch(0.74 0.12 75)', w=600, h=600, crop=None):
    """A drawn illustration of folded dhaka cloth, standing in for product photography."""
    vb = crop or f'0 0 {w} {h}'
    return f'''<svg viewBox="{vb}" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" aria-label="Illustration of a folded dhaka shawl">
<defs>
 <pattern id="dk" width="48" height="48" patternUnits="userSpaceOnUse" patternTransform="rotate(-8)">
  <rect width="48" height="48" fill="{base}"/>
  <path d="M0 24 12 12 24 24 36 12 48 24" stroke="{dark}" stroke-width="4" fill="none"/>
  <path d="M24 4 30 10 24 16 18 10z" fill="{light}"/>
  <path d="M0 40h48" stroke="{gold}" stroke-width="3"/>
  <path d="M0 44h48" stroke="{dark}" stroke-width="2"/>
  <circle cx="6" cy="34" r="2" fill="{light}"/><circle cx="30" cy="34" r="2" fill="{light}"/>
 </pattern>
 <linearGradient id="fold" x1="0" y1="0" x2="1" y2="0">
  <stop offset="0" stop-color="#000" stop-opacity="0.18"/><stop offset="0.35" stop-color="#000" stop-opacity="0"/>
  <stop offset="0.7" stop-color="#fff" stop-opacity="0.08"/><stop offset="1" stop-color="#000" stop-opacity="0.22"/>
 </linearGradient>
</defs>
<rect width="{w}" height="{h}" fill="oklch(0.93 0.012 70)"/>
<ellipse cx="{w*0.5}" cy="{h*0.83}" rx="{w*0.36}" ry="{h*0.05}" fill="oklch(0.3 0.02 60)" opacity="0.18"/>
<path d="M{w*0.17} {h*0.26} L{w*0.83} {h*0.22} L{w*0.86} {h*0.78} L{w*0.14} {h*0.82} Z" fill="url(#dk)"/>
<path d="M{w*0.17} {h*0.26} L{w*0.83} {h*0.22} L{w*0.86} {h*0.78} L{w*0.14} {h*0.82} Z" fill="url(#fold)"/>
<path d="M{w*0.14} {h*0.82} L{w*0.86} {h*0.78} L{w*0.86} {h*0.80} L{w*0.14} {h*0.845} Z" fill="{light}"/>
<g stroke="{light}" stroke-width="2">{''.join(f'<path d="M{w*0.16+i*w*0.034:.0f} {h*0.845-i*h*0.0021:.0f}v{h*0.035:.0f}"/>' for i in range(21))}</g>
</svg>'''

def body(mobile):
    stars = ''.join(icon('star',14,0) .replace('fill="none"','fill="currentColor"') for _ in range(5))
    thumbs = ''.join(f'<i class="{"on" if i==0 else ""}">{shawl_svg(*c)}</i>' for i,c in enumerate([
        (), ('oklch(0.42 0.11 35)','oklch(0.22 0.03 30)','oklch(0.93 0.02 75)','oklch(0.74 0.12 75)',600,600,'150 150 300 300'),
        ('oklch(0.40 0.08 265)','oklch(0.20 0.03 265)','oklch(0.93 0.02 75)','oklch(0.74 0.12 75)'),
        ('oklch(0.70 0.14 65)','oklch(0.30 0.05 40)','oklch(0.96 0.02 80)','oklch(0.45 0.11 35)'),
        ('oklch(0.42 0.11 35)','oklch(0.22 0.03 30)','oklch(0.93 0.02 75)','oklch(0.74 0.12 75)',600,600,'60 360 300 220')]))
    return f'''
<div class="promo">Cash on delivery across Nepal. Free delivery inside the valley on orders over {npr(5000)}.</div>
<header class="hdr">{'' if not mobile else icon('menu',22)}
 <a class="brand" href="#"><span class="mark">{icon('star',14,0).replace('fill="none"','fill="#fff"')}</span>Himal Thread Co.</a>
 <nav class="cats"><a class="on" href="#">Shawls</a><a href="#">Topi</a><a href="#">Bags</a><a href="#">Home textiles</a><a href="#">Gifts</a></nav>
 <div class="icons">{icon('search',22)}<span class="bagc">{icon('bag',22)}<i class="num">1</i></span></div></header>
<div class="wrap">
<div class="crumbs">Shawls<span>/</span>Dhaka<span>/</span>Hand-loomed Dhaka shawl</div>
<div class="pdp">
 <div class="thumbs">{thumbs}</div>
 <div class="gal"><div class="main">{shawl_svg()}<span class="illus">Drawn placeholder, not a product photo</span><span class="counter num">1 / 5</span></div>
  <div class="dots"><i class="on"></i><i></i><i></i><i></i><i></i></div></div>
 <div class="info">
  <h1>Hand-loomed Dhaka shawl</h1>
  <div class="rating"><span class="stars">{stars}</span><span class="num">4.7 from 38 reviews</span></div>
  <div class="price num"><b>{npr(3450)}</b><s>{npr(3900)}</s><span class="save">You save {npr(450)}</span></div>
  <div class="tax">Price includes VAT. Delivery is calculated below.</div>
  <div class="pay"><span class="cod">{icon('cash',16)}Cash on delivery</span><span>{icon('bank',16)}Bank transfer</span></div>
  <div class="opt"><div class="lab"><b>Colour:</b> <span>Madder red</span></div>
   <div class="sw"><i class="on" style="background:oklch(0.42 0.11 35)"></i><i style="background:oklch(0.40 0.08 265)"></i><i style="background:oklch(0.70 0.14 65)"></i><i style="background:oklch(0.25 0.01 250)"></i></div></div>
  <div class="opt"><div class="lab"><b>Size</b></div>
   <div class="sizes"><div class="size">Standard<small class="num">70 × 180 cm</small></div><div class="size on">Wide<small class="num">90 × 200 cm</small></div></div>
   <div class="stock num">Only 3 left in Wide</div></div>
  <div class="buy"><div class="qty"><span>−</span><b class="num">1</b><span>+</span></div><a class="btn-m" href="#">{icon('bag',18)}Add to bag</a><a class="btn-o" href="#" aria-label="Save">{icon('heart',20)}</a></div>
  <div class="deliv">
   <div class="row">{icon('truck',18)}<div><b>Delivery to Kathmandu: {npr(100)}</b><span class="s">Arrives Friday 19 to Saturday 20 December. Order before 2 PM to ship today.</span></div><a href="#">Change</a></div>
   <div class="row">{icon('return',18)}<div><b>7-day returns</b><span class="s">Unused, with tags. Free pickup inside the valley.</span></div></div>
  </div>
  <div class="acc"><div>Description{icon('plus',18)}</div><div>Materials and care{icon('plus',18)}</div><div>Reviews (38){icon('plus',18)}</div></div>
 </div>
</div></div>
<div class="sticky"><div class="p">Wide, Madder red<b class="num">{npr(3450)}</b></div><a class="btn-m" href="#">{icon('bag',18)}Add to bag</a></div>
<div class="sample-flag">Mockup with sample data</div>'''

def product(w, h, mode):
    # mode: 'file' = responsive HTML (media query), 'mobile' / 'desktop' = fixed render for the PDF renderer
    css = CSS + ('@media (min-width:1024px){' + DESK + '}' if mode == 'file' else DESK if mode == 'desktop' else '')
    return page('Product page, storefront mockup', css, body(mode != 'desktop'), w, h)
