from common import icon, npr, page

SHELL_CSS = """
body{width:1440px;height:900px;overflow:hidden}
.app{display:flex;height:900px}
.side{width:240px;flex:none;background:var(--surface-sunken);border-right:1px solid var(--border);display:flex;flex-direction:column;padding:12px 12px 14px}
.store{display:flex;align-items:center;gap:10px;padding:6px 8px;border-radius:8px}
.logo{width:28px;height:28px;border-radius:7px;background:oklch(0.42 0.11 35);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:650;font-size:13px}
.store b{display:block;font-weight:600;font-size:14px;line-height:18px}
.store span{display:block;font-size:12px;line-height:16px;color:var(--text-secondary)}
.store .ic{margin-left:auto;color:var(--text-muted)}
.cmdk{margin:12px 0 10px;height:32px;border:1px solid var(--border);background:var(--surface);border-radius:8px;display:flex;align-items:center;gap:8px;padding:0 8px 0 10px;color:var(--text-muted);font-size:13px}
.cmdk kbd{margin-left:auto;font:500 11px/16px Inter,sans-serif;color:var(--text-secondary);border:1px solid var(--border);border-radius:4px;padding:0 5px;background:var(--surface-sunken)}
.nav a{display:flex;align-items:center;gap:10px;height:34px;padding:0 10px;border-radius:7px;color:var(--text-secondary);font-weight:500}
.nav a .ic{color:var(--text-muted)}
.nav a.on{background:var(--accent-subtle);color:var(--text-primary)}
.nav a.on .ic{color:var(--accent)}
.nav .count{margin-left:auto;font-size:12px;color:var(--text-secondary)}
.nav .sep{height:1px;background:var(--border);margin:10px 4px}
.navlabel{font-size:12px;color:var(--text-muted);padding:0 10px;margin:4px 0 4px}
.side .foot{margin-top:auto;border-top:1px solid var(--border);padding-top:12px;display:flex;align-items:center;gap:10px;font-size:13px}
.avatar{width:28px;height:28px;border-radius:50%;background:var(--neutral-subtle);color:var(--text-secondary);display:flex;align-items:center;justify-content:center;font-weight:600;font-size:12px;border:1px solid var(--border)}
.side .foot small{display:block;color:var(--text-muted);font-size:12px;line-height:16px}
.main{flex:1;min-width:0;padding:22px 32px 24px;position:relative}
.ph{display:flex;align-items:flex-end;gap:12px;margin-bottom:18px}
.ph h1{font-size:24px;line-height:32px;font-weight:600;letter-spacing:-0.01em;margin:0}
.ph p{margin:2px 0 0;color:var(--text-secondary);font-size:13px}
.ph .acts{margin-left:auto;display:flex;gap:8px;align-items:center}
.seg{display:inline-flex;border:1px solid var(--border-strong);border-radius:8px;overflow:hidden;height:32px}
.seg span{padding:0 11px;display:flex;white-space:nowrap;align-items:center;font-weight:500;color:var(--text-secondary);border-right:1px solid var(--border)}
.seg span:last-child{border-right:0}
.seg span.on{background:var(--surface-sunken);color:var(--text-primary);box-shadow:inset 0 -2px 0 var(--accent)}
.ch-d{display:none} [data-theme="dark"] .ch-l{display:none} [data-theme="dark"] .ch-d{display:block}
.panel{background:var(--surface);border:1px solid var(--border);border-radius:12px}
.panel-h{display:flex;align-items:center;gap:8px;padding:14px 18px 10px}
.panel-h h2{font-size:15px;line-height:20px;font-weight:600;margin:0}
.panel-h .more{margin-left:auto;font-size:13px;font-weight:500}
"""

NAV = [('home','Overview',None),('orders','Orders','12'),('box','Products','64'),('stack','Inventory',None),
       ('users','Customers',None),('tag','Discounts',None),('chart','Analytics',None)]

def shell(active, content):
    items = ''.join(
        f'<a class="{"on" if label==active else ""}" href="#">{icon(ic)}{label}'
        f'{f"<span class=count num>{c}</span>" if c else ""}</a>' for ic,label,c in NAV)
    return f'''<div class="app">
<aside class="side">
 <div class="store"><div class="logo">H</div><div><b>Himal Thread Co.</b><span>himalthread.com.np</span></div>{icon('chev',14)}</div>
 <div class="cmdk">{icon('search',15)}Search or jump to<kbd>Ctrl K</kbd></div>
 <nav class="nav">{items}<div class="sep"></div>
  <a href="#">{icon('store')}View storefront{icon('ext',13,cls='x')}</a>
  <a href="#">{icon('gear')}Settings</a></nav>
 <div class="foot"><div class="avatar">PS</div><div>Pratima Shrestha<small>Owner</small></div></div>
</aside>
<main class="main">{content}</main></div>'''

# ---------------------------------------------------------------- overview
OV_CSS = """
.grid1{display:grid;grid-template-columns:1.32fr 1fr;gap:16px;margin-bottom:16px}
.att{padding-bottom:6px}
.att .panel-h .badge{margin-left:2px}
.att-row{display:grid;grid-template-columns:52px 1fr auto;align-items:center;gap:6px 14px;padding:10px 18px;border-top:1px solid var(--border)}
.att-row .n{font-size:24px;line-height:32px;font-weight:600;letter-spacing:-0.01em;text-align:right}
.att-row .n.warn{color:var(--warning)} .att-row .n.dang{color:var(--danger)} .att-row .n.acc{color:var(--accent)}
.att-row b{display:block;font-weight:500;font-size:14px}
.att-row span{display:block;color:var(--text-secondary);font-size:13px;line-height:18px}
.att-row .btn{height:30px}
.kpis{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr}
.kpi{padding:16px 18px;border-right:1px solid var(--border);border-bottom:1px solid var(--border)}
.kpi:nth-child(2n){border-right:0} .kpi:nth-child(n+3){border-bottom:0}
.kpi .l{color:var(--text-secondary);font-size:13px}
.kpi .v{font-size:24px;line-height:32px;font-weight:600;letter-spacing:-0.01em;margin:6px 0 4px}
.kpi .d{font-size:12px;line-height:16px;color:var(--text-secondary)}
.kpi .d .up{color:var(--success);font-weight:500} .kpi .d .down{color:var(--danger);font-weight:500}
.grid2{display:grid;grid-template-columns:1.32fr 1fr;gap:16px}
.chart{padding-bottom:14px}
.legend{display:flex;white-space:nowrap;gap:16px;margin-left:auto;font-size:12px;color:var(--text-secondary)}
.legend i{display:inline-block;width:14px;height:2px;background:var(--accent);vertical-align:middle;margin-right:6px}
.legend i.prev{background:none;border-top:2px dashed var(--border-strong);height:0}
.mix{display:flex;gap:18px;padding:10px 18px 0;border-top:1px solid var(--border);margin-top:6px;font-size:13px;color:var(--text-secondary)}
.mix b{color:var(--text-primary);font-weight:500}
.bar{display:flex;height:8px;border-radius:4px;overflow:hidden;margin:10px 18px 0}
.bar span{display:block}
.ro-row{display:grid;grid-template-columns:1fr auto;gap:2px 12px;padding:9px 18px;border-top:1px solid var(--border)}
.ro-row .who{font-weight:500}
.ro-row .meta{color:var(--text-secondary);font-size:12px;line-height:16px}
.ro-row .amt{text-align:right;font-weight:500}
.ro-row .st{text-align:right}
"""

CH = {
 'light': dict(border='oklch(0.90 0.005 80)', muted='oklch(0.54 0.010 250)', area='oklch(0.95 0.025 210)', strong='oklch(0.78 0.006 80)', accent='oklch(0.50 0.10 210)', surface='oklch(1 0 0)'),
 'dark':  dict(border='oklch(0.30 0.008 250)', muted='oklch(0.62 0.008 250)', area='oklch(0.28 0.040 210)', strong='oklch(0.48 0.010 250)', accent='oklch(0.72 0.11 210)', surface='oklch(0.21 0.006 250)'),
}
def chart(w=680, h=196):
    # SVG attributes take literal colors, so the chart is drawn once per theme and CSS shows the right one.
    return (f'<div class="ch-l">{chart_svg(w, h, CH["light"])}</div>'
            f'<div class="ch-d">{chart_svg(w, h, CH["dark"])}</div>')

def chart_svg(w, h, c):
    cur = [9.2,11.8,10.4,14.1,12.6,8.9,15.2,16.8,13.9,12.2,17.4,18.9,14.6,13.1,19.6,21.3,16.2,15.4,20.8,23.5,18.1,17.0,22.6,24.9,19.7,18.3,25.8,27.4,21.6,23.9]
    prev= [8.1,9.6,9.9,11.2,10.8,8.2,12.4,13.0,11.6,10.9,13.8,15.1,12.0,11.4,15.3,16.6,13.8,12.9,16.4,17.9,14.6,14.0,17.2,18.8,15.9,15.1,19.0,20.4,17.3,18.2]
    left, right, top, bot = 44, 8, 10, 26
    pw, ph = w-left-right, h-top-bot
    ymax = 30
    def pts(a): return ' '.join(f'{left+i*pw/(len(a)-1):.1f},{top+ph-(v/ymax)*ph:.1f}' for i,v in enumerate(a))
    grid = ''
    for v in (0,10,20,30):
        y = top+ph-(v/ymax)*ph
        grid += f'<line x1="{left}" x2="{w-right}" y1="{y:.1f}" y2="{y:.1f}" stroke="{c['border']}" stroke-width="1"/>'
        grid += f'<text x="{left-8}" y="{y+4:.1f}" text-anchor="end" font-size="11" fill="{c['muted']}" class="num">{"Rs "+str(v)+"k" if v else "0"}</text>'
    labels = ''
    for i,d in [(0,'18 Nov'),(7,'25 Nov'),(14,'2 Dec'),(21,'9 Dec'),(29,'17 Dec')]:
        x = left+i*pw/29
        labels += f'<text x="{x:.1f}" y="{h-6}" text-anchor="{"end" if i==29 else "middle" if i else "start"}" font-size="11" fill="{c['muted']}">{d}</text>'
    lx = left+pw; ly = top+ph-(cur[-1]/ymax)*ph
    area = f'{left},{top+ph} ' + pts(cur) + f' {lx:.1f},{top+ph}'
    return f'''<svg width="{w}" height="{h}" viewBox="0 0 {w} {h}" role="img" aria-label="Daily revenue, last 30 days">
{grid}{labels}
<polygon points="{area}" fill="{c['area']}"/>
<polyline points="{pts(prev)}" fill="none" stroke="{c['strong']}" stroke-width="1.5" stroke-dasharray="4 4"/>
<polyline points="{pts(cur)}" fill="none" stroke="{c['accent']}" stroke-width="2" stroke-linejoin="round"/>
<circle cx="{lx:.1f}" cy="{ly:.1f}" r="4" fill="{c['surface']}" stroke="{c['accent']}" stroke-width="2"/>
</svg>'''

def overview(theme=None):
    att = [
        ('3','warn','Bank transfers to confirm', f'{npr(14600)} waiting, the oldest since Monday','Review'),
        ('5','acc','COD orders to pack for today’s pickup','Courier collects at 3:00 PM','Print labels'),
        ('4','warn','Variants low on stock','Dhaka topi, Indigo, size M has 2 left','Restock'),
        ('2','dang','Deliveries refused at the door','Parcels are on their way back to you','View orders'),
    ]
    att_html = ''.join(f'<div class="att-row"><div class="n num {c}">{n}</div><div><b>{t}</b><span>{d}</span></div>'
                       f'<a class="btn" href="#">{a}</a></div>' for n,c,t,d,a in att)
    kpis = [
        ('Revenue', npr(482350), '<span class="up">+12.4%</span> on the previous 30 days'),
        ('Orders', '186', '<span class="up">+9</span> on the previous 30 days'),
        ('Average order', npr(2593), '<span class="down">−1.8%</span> on the previous 30 days'),
        ('Cash on delivery to collect', npr(38200), '17 parcels out with couriers'),
    ]
    kpi_html = ''.join(f'<div class="kpi"><div class="l">{l}</div><div class="v num">{v}</div><div class="d num">{d}</div></div>' for l,v,d in kpis)
    recent = [
        ('Sita Karki','#1042','Lalitpur','4 min ago',3300,'COD pending','b-warning'),
        ('Ram Tamang','#1041','Bhaktapur','26 min ago',1150,'Paid','b-success'),
        ('Anjali Gurung','#1040','Pokhara','1 h ago',6850,'Awaiting transfer','b-info'),
        ('Bikash Thapa','#1039','Kathmandu','2 h ago',2400,'COD pending','b-warning'),
        ('Nisha Rai','#1038','Dharan','3 h ago',4200,'Paid','b-success'),
        ('Suman Maharjan','#1037','Kirtipur','5 h ago',1780,'Refused','b-danger'),
    ]
    ro = ''.join(f'<div class="ro-row"><div><span class="who">{n}</span><div class="meta num">{o}, {city}, {t}</div></div>'
                 f'<div><div class="amt num">{npr(a)}</div><div class="st"><span class="badge {bc}">{s}</span></div></div></div>'
                 for n,o,city,t,a,s,bc in recent)
    content = f'''
<div class="ph"><div><h1>Overview</h1><p>Wednesday, 17 December. Figures compare the last 30 days with the 30 days before.</p></div>
 <div class="acts"><div class="seg"><span>Today</span><span>7 days</span><span class="on">30 days</span><span>90 days</span></div>
 <a class="btn btn-primary" href="#">{icon('plus')}Add product</a></div></div>
<div class="grid1">
 <section class="panel att"><div class="panel-h"><h2>Needs attention</h2><span class="badge b-neutral num">14 tasks</span><a class="more" href="#">All tasks</a></div>{att_html}</section>
 <section class="panel kpis">{kpi_html}</section>
</div>
<div class="grid2">
 <section class="panel chart"><div class="panel-h"><h2>Revenue</h2><div class="legend"><span><i></i>Last 30 days</span><span><i class="prev"></i>Previous 30 days</span></div></div>
  <div style="padding:0 10px 0 8px">{chart(680, 372)}</div>
  <div class="bar"><span style="width:64%;background:var(--accent)"></span><span style="width:36%;background:var(--border-strong)"></span></div>
  <div class="mix"><span><b>64%</b> cash on delivery, {npr(308700)}</span><span><b>36%</b> bank transfer, {npr(173650)}</span></div>
 </section>
 <section class="panel"><div class="panel-h"><h2>Recent orders</h2><a class="more" href="#">View all orders</a></div>{ro}</section>
</div>
<div class="sample-flag">Mockup with sample data</div>'''
    return page('Overview, dashboard mockup', SHELL_CSS+OV_CSS, shell('Overview', content), 1440, 900, theme)

# ---------------------------------------------------------------- orders
OR_CSS = """
.main.with-sheet{padding-right:452px}
.views{display:flex;gap:4px;border-bottom:1px solid var(--border);margin-bottom:12px}
.views a{display:flex;gap:6px;white-space:nowrap;align-items:center;padding:8px 10px 10px;color:var(--text-secondary);font-weight:500;border-bottom:2px solid transparent;margin-bottom:-1px}
.views a.on{color:var(--text-primary);border-bottom-color:var(--accent)}
.views a .c{font-size:12px;color:var(--text-muted)}
.tools{display:flex;gap:8px;align-items:center;margin-bottom:10px;flex-wrap:nowrap}
.inp{height:32px;border:1px solid var(--border-strong);border-radius:8px;background:var(--surface);display:flex;align-items:center;gap:8px;padding:0 10px;color:var(--text-muted);width:184px;flex:none;white-space:nowrap;font-size:13px}
.chip{height:28px;border:1px dashed var(--border-strong);border-radius:999px;display:inline-flex;align-items:center;gap:6px;padding:0 10px;font-size:13px;color:var(--text-secondary);white-space:nowrap}
.chip.set{border-style:solid;background:var(--accent-subtle);border-color:transparent;color:var(--text-primary)}
.chip.set b{font-weight:500}
.chip .ic{color:var(--text-muted)}
.bulk{display:flex;align-items:center;gap:6px;height:42px;padding:0 6px 0 12px;background:var(--surface);border:1px solid var(--accent);border-radius:10px;margin-bottom:10px;box-shadow:0 0 0 3px var(--accent-subtle)}
.bulk .sel{font-weight:600;margin-right:6px}
.bulk .btn{height:30px}
.bulk .end{margin-left:auto}
table{width:100%;border-collapse:separate;border-spacing:0;background:var(--surface);border:1px solid var(--border);border-radius:12px;overflow:hidden;font-size:13px}
th{text-align:left;font-weight:500;color:var(--text-secondary);font-size:12px;height:36px;padding:0 10px;background:var(--surface-sunken);border-bottom:1px solid var(--border);white-space:nowrap}
td{height:41px;padding:0 10px;vertical-align:middle;border-bottom:1px solid var(--border);white-space:nowrap}
tr:last-child td{border-bottom:0}
td.r,th.r{text-align:right}
tr.sel td{background:var(--accent-subtle)}
tr.open td{background:var(--accent-subtle);font-weight:500}
tr.open td:first-child{box-shadow:inset 3px 0 0 var(--accent)}
.cb{width:16px;height:16px;border:1.5px solid var(--border-strong);border-radius:4px;display:inline-flex;align-items:center;justify-content:center;background:var(--surface);vertical-align:middle}
.cb.on{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
.cb.mixed{background:var(--accent);border-color:var(--accent)}
.cb.mixed::after{content:"";width:8px;height:2px;background:var(--on-accent);border-radius:1px}
.ord{font-weight:600}
.cust b{font-weight:500;display:block;line-height:16px}
.cust span{color:var(--text-muted);font-size:12px;line-height:15px}
.muted{color:var(--text-secondary)}
.tfoot{display:flex;justify-content:space-between;color:var(--text-secondary);font-size:13px;margin-top:10px}
.sheet{position:absolute;top:0;right:0;bottom:0;width:428px;background:var(--surface);box-shadow:var(--shadow-sheet);display:flex;flex-direction:column}
.sh-h{padding:18px 20px 14px;border-bottom:1px solid var(--border)}
.sh-h .top{display:flex;align-items:center;gap:8px}
.sh-h h2{margin:0;font-size:18px;line-height:28px;font-weight:600}
.sh-h .top .x{margin-left:auto;color:var(--text-muted);display:flex;gap:12px}
.sh-h p{margin:2px 0 8px;color:var(--text-secondary);font-size:13px}
.sh-b{padding:4px 20px;flex:1;overflow:hidden}
.sh-sec{padding:12px 0;border-bottom:1px solid var(--border)}
.sh-sec:last-child{border-bottom:0}
.sh-sec h3{margin:0 0 8px;font-size:13px;line-height:18px;font-weight:600}
.kv{display:flex;gap:10px;align-items:flex-start;font-size:13px;line-height:19px;margin-bottom:5px;color:var(--text-primary)}
.kv .ic{color:var(--text-muted);margin-top:2px;flex:none}
.kv .s{color:var(--text-secondary)}
.item{display:grid;grid-template-columns:40px 1fr auto;gap:10px;align-items:center;margin-bottom:8px;font-size:13px}
.thumb{width:40px;height:40px;border-radius:6px;border:1px solid var(--border);overflow:hidden}
.item small{display:block;color:var(--text-secondary);font-size:12px;line-height:16px}
.tot{display:flex;justify-content:space-between;font-size:13px;line-height:22px;color:var(--text-secondary)}
.tot.g{color:var(--text-primary);font-weight:600;border-top:1px solid var(--border);margin-top:4px;padding-top:6px}
.collect{display:flex;align-items:center;gap:10px;margin-top:10px;padding:9px 12px;border-radius:8px;background:var(--warning-subtle);font-size:13px}
.collect .ic{color:var(--warning)}
.tl{position:relative;padding-left:18px}
.tl div{position:relative;font-size:13px;line-height:18px;margin-bottom:9px}
.tl div::before{content:"";position:absolute;left:-18px;top:5px;width:8px;height:8px;border-radius:50%;background:var(--border-strong)}
.tl div.now::before{background:var(--accent)}
.tl::before{content:"";position:absolute;left:3.5px;top:8px;bottom:14px;width:1px;background:var(--border)}
.tl small{color:var(--text-muted);font-size:12px;margin-left:6px}
.sh-f{border-top:1px solid var(--border);padding:12px 20px;display:flex;gap:8px;background:var(--surface)}
.sh-f .btn-primary{margin-left:auto}
"""

def thumb(c1, c2):
    return (f'<svg width="40" height="40" viewBox="0 0 40 40"><rect width="40" height="40" fill="{c1}"/>'
            f'<path d="M0 10 10 0 20 10 30 0 40 10M0 30 10 20 20 30 30 20 40 30" stroke="{c2}" stroke-width="3" fill="none"/>'
            f'<path d="M0 20h40" stroke="oklch(0.95 0.01 80)" stroke-width="2"/></svg>')

def orders(theme=None):
    rows = [
        # sel, open, order, name, place, date, payment(label,cls), fulfil(label,cls), items, total
        (1,1,'#1042','Sita Karki','Lalitpur','Today, 2:41 PM',('COD pending','b-warning'),('Unfulfilled','b-neutral'),2,3300),
        (1,0,'#1039','Bikash Thapa','Kathmandu','Today, 12:05 PM',('COD pending','b-warning'),('Unfulfilled','b-neutral'),1,2400),
        (1,0,'#1036','Pooja Adhikari','Bharatpur','Today, 9:18 AM',('COD pending','b-warning'),('Unfulfilled','b-neutral'),3,5650),
        (0,0,'#1040','Anjali Gurung','Pokhara','Today, 1:47 PM',('Awaiting transfer','b-info'),('Unfulfilled','b-neutral'),4,6850),
        (0,0,'#1035','Kiran Shahi','Butwal','Yesterday',('Awaiting transfer','b-info'),('Unfulfilled','b-neutral'),1,1450),
        (0,0,'#1033','Rojina Lama','Kathmandu','Yesterday',('Paid','b-success'),('Unfulfilled','b-neutral'),2,4100),
        (0,0,'#1031','Dipesh K.C.','Lalitpur','15 Dec',('COD pending','b-warning'),('Packed','b-accent'),1,1150),
        (0,0,'#1030','Sarita Bhandari','Biratnagar','15 Dec',('Paid','b-success'),('Packed','b-accent'),2,3900),
        (0,0,'#1028','Manish Joshi','Hetauda','14 Dec',('COD pending','b-warning'),('Unfulfilled','b-neutral'),1,2250),
        (0,0,'#1027','Laxmi Dahal','Janakpur','14 Dec',('Awaiting transfer','b-info'),('Unfulfilled','b-neutral'),2,3600),
        (0,0,'#1025','Prakash Bista','Dhangadhi','13 Dec',('COD pending','b-warning'),('Unfulfilled','b-neutral'),1,1780),
        (0,0,'#1024','Sunita Magar','Tansen','13 Dec',('Paid','b-success'),('Unfulfilled','b-neutral'),3,5200),
    ]
    trs = ''
    for sel,op,o,n,pl,d,(pl1,pc),(fl,fc),it,tot in rows:
        cls = 'open' if op else ('sel' if sel else '')
        cb = f'<span class="cb on">{icon("check",12,2.5)}</span>' if sel else '<span class="cb"></span>'
        trs += (f'<tr class="{cls}"><td style="width:36px">{cb}</td><td class="ord num">{o}</td>'
                f'<td class="cust"><b>{n}</b><span>{pl}</span></td><td class="muted num">{d}</td>'
                f'<td><span class="badge {pc}">{pl1}</span></td><td><span class="badge {fc}">{fl}</span></td>'
                f'<td class="r num muted">{it}</td><td class="r num" style="font-weight:500">{npr(tot)}</td></tr>')
    sheet = f'''<aside class="sheet" aria-label="Order 1042">
 <div class="sh-h"><div class="top"><h2 class="num">Order #1042</h2><span class="badge b-warning">COD pending</span><span class="badge b-neutral">Unfulfilled</span>
   <span class="x">{icon('more',18)}{icon('x',18)}</span></div>
  <p class="num">Placed today at 2:41 PM on the storefront</p></div>
 <div class="sh-b">
  <div class="sh-sec"><h3>Customer</h3>
   <div class="kv">{icon('users',15)}<div>Sita Karki <span class="s">(first order)</span></div></div>
   <div class="kv">{icon('phone',15)}<div class="num">98XX-XXX-120 <span class="s">(sample number)</span></div></div>
   <div class="kv">{icon('pin',15)}<div>Ward 4, Kumaripati, near Patan Dhoka<br><span class="s">Lalitpur Metropolitan City, Lalitpur, Bagmati Province</span></div></div>
  </div>
  <div class="sh-sec"><h3>Items</h3>
   <div class="item"><div class="thumb">{thumb('oklch(0.42 0.11 35)','oklch(0.22 0.02 30)')}</div><div>Dhaka shoulder bag<small>Madder red, quantity 1</small></div><div class="num">{npr(2250)}</div></div>
   <div class="item"><div class="thumb">{thumb('oklch(0.40 0.08 265)','oklch(0.80 0.12 75)')}</div><div>Dhaka topi<small>Indigo, size M, quantity 1</small></div><div class="num">{npr(950)}</div></div>
   <div class="tot num"><span>Subtotal, 2 items</span><span>{npr(3200)}</span></div>
   <div class="tot num"><span>Delivery inside the valley</span><span>{npr(100)}</span></div>
   <div class="tot g num"><span>Total</span><span>{npr(3300)}</span></div>
   <div class="collect">{icon('cash',16)}<div>The rider collects <b class="num">{npr(3300)}</b> in cash at delivery.</div></div>
  </div>
  <div class="sh-sec"><h3>Activity</h3><div class="tl">
   <div class="now">Order placed by the customer<small>2:41 PM</small></div>
   <div>Confirmation SMS sent to the customer<small>2:41 PM</small></div>
   <div>Stock reserved for 2 items<small>2:41 PM</small></div></div></div>
 </div>
 <div class="sh-f"><a class="btn" href="#">{icon('print')}Print label</a><a class="btn btn-quiet" href="#">Cancel order</a><a class="btn btn-primary" href="#">{icon('check')}Mark as packed</a></div>
</aside>'''
    content = f'''
<div class="ph"><div><h1>Orders</h1><p class="num">186 orders in the last 30 days</p></div>
 <div class="acts"><a class="btn" href="#">{icon('download')}Export CSV</a><a class="btn btn-primary" href="#">{icon('plus')}Create order</a></div></div>
<div class="views"><a href="#">All <span class="c num">186</span></a><a class="on" href="#">Unfulfilled <span class="c num">12</span></a><a href="#">Unpaid <span class="c num">7</span></a><a href="#">Out for delivery <span class="c num">17</span></a><a href="#">Returns <span class="c num">2</span></a></div>
<div class="tools"><div class="inp">{icon('search',15)}Order, name or phone</div>
 <span class="chip set">Fulfilment: <b>Unfulfilled</b>{icon('x',13)}</span><span class="chip">{icon('plus',13)}Payment</span><span class="chip">{icon('plus',13)}Date</span>
 <a class="btn btn-quiet" style="margin-left:auto" href="#">Newest first{icon('chev',14)}</a></div>
<div class="bulk"><span class="cb mixed"></span><span class="sel num">3 selected</span>
 <a class="btn" href="#">{icon('check')}Mark as packed</a><a class="btn" href="#">{icon('print')}Print labels</a><a class="btn" href="#">{icon('truck')}Book courier pickup</a>
 <a class="btn btn-quiet end" href="#">Clear</a></div>
<table><thead><tr><th><span class="cb mixed"></span></th><th>Order</th><th>Customer</th><th>Placed</th><th>Payment</th><th>Fulfilment</th><th class="r">Items</th><th class="r">Total</th></tr></thead><tbody>{trs}</tbody></table>
<div class="tfoot num"><span>12 of 12 unfulfilled orders</span><span>Selected total {npr(11350)}</span></div>
{sheet}'''
    return page('Orders, dashboard mockup', SHELL_CSS+OR_CSS,
                shell('Orders', content).replace('<main class="main">','<main class="main with-sheet">')
                + '<div class="sample-flag" style="right:440px">Mockup with sample data</div>', 1440, 900, theme)
