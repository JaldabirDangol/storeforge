"""Seller dashboard Overview (sample data only). Owned by the overview workstream.
Order of blocks is also the phone order: Needs attention, key figures, revenue chart, recent orders."""
from common import icon, npr, page
from shell import SHELL_CSS, shell

# ---------------------------------------------------------------- overview
OV_CSS = """
.grid1,.grid2{display:grid;grid-template-columns:minmax(0,1.32fr) minmax(0,1fr);gap:16px}
.grid1{margin-bottom:16px}
.ph .btn-primary .lbl{display:inline}

/* needs attention */
.att{padding-bottom:4px}
.att-row{display:grid;grid-template-columns:40px minmax(0,1fr) auto;grid-template-areas:"n t a" "n s a";align-items:center;gap:0 14px;padding:11px 18px;border-top:1px solid var(--border)}
.att-row .n{grid-area:n;font-size:24px;line-height:32px;font-weight:600;letter-spacing:-0.01em;text-align:right}
.att-row .n.warn{color:var(--warning)} .att-row .n.dang{color:var(--danger)} .att-row .n.acc{color:var(--accent)}
.att-row b{grid-area:t;display:block;font-weight:500;font-size:14px;line-height:20px}
.att-row .s{grid-area:s;display:block;color:var(--text-secondary);font-size:13px;line-height:18px}
.att-row .btn{grid-area:a;height:30px}

/* key figures: one headline figure per cell */
.kpis{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr}
.kpi{padding:16px 18px;border-right:1px solid var(--border);border-bottom:1px solid var(--border);min-width:0}
.kpi:nth-child(2n){border-right:0} .kpi:nth-child(n+3){border-bottom:0}
.kpi .l{color:var(--text-secondary);font-size:13px;line-height:18px;display:flex;align-items:center;gap:6px}
.kpi .l .ic{color:var(--text-muted)}
.kpi .v{font-size:24px;line-height:32px;font-weight:600;letter-spacing:-0.01em;margin:6px 0 4px;white-space:nowrap}
.kpi .d{font-size:12px;line-height:16px;color:var(--text-secondary)}
.kpi .d+.d{margin-top:2px}
.kpi .d .up{color:var(--success);font-weight:500} .kpi .d .down{color:var(--danger);font-weight:500}
.kpi.cod .v{color:var(--warning)}

/* revenue chart */
.chart{padding-bottom:14px;display:flex;flex-direction:column}
.legend{display:flex;white-space:nowrap;gap:16px;margin-left:auto;font-size:12px;color:var(--text-secondary)}
.legend i{display:inline-block;width:14px;height:2px;background:var(--accent);vertical-align:middle;margin-right:6px}
.legend i.prev{background:none;border-top:2px dashed var(--border-strong);height:0}
.plot{padding:4px 12px 0 6px;flex:1;display:flex;align-items:center}
.plot svg{display:block;width:100%;height:auto}
.plot .narrow,.plot .mid{display:none}
.cg-grid{stroke:var(--border)} .cg-t{fill:var(--text-muted);font-family:Inter,sans-serif}
.cg-prev{stroke:var(--border-strong)} .cg-cur{stroke:var(--accent)} .cg-dot{fill:var(--surface);stroke:var(--accent)}
.mixwrap{border-top:1px solid var(--border);margin-top:10px;padding:12px 18px 0}
.mixwrap h3{margin:0 0 8px;font-size:13px;line-height:18px;font-weight:500;color:var(--text-secondary)}
.bar{display:flex;gap:2px;height:8px;border-radius:4px;overflow:hidden}
.bar span{display:block}
.mix{display:flex;flex-wrap:wrap;gap:4px 20px;margin-top:8px;font-size:13px;color:var(--text-secondary)}
.mix b{color:var(--text-primary);font-weight:500}
.mix i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:6px;vertical-align:0}

/* recent orders */
.ro-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 12px;padding:9px 18px;border-top:1px solid var(--border)}
.ro-row .who{font-weight:500}
.ro-row .meta{color:var(--text-secondary);font-size:12px;line-height:16px}
.ro-row .amt{text-align:right;font-weight:500}
.ro-row .st{text-align:right}

@media (max-width:1279.98px){
  .plot .wide{display:none} .plot .mid{display:block}
  .grid1,.grid2{grid-template-columns:minmax(0,1fr)}
  .grid2{gap:16px}
  .kpis{grid-template-columns:repeat(4,minmax(0,1fr));grid-template-rows:auto}
  .kpi{border-bottom:0}
  .kpi:nth-child(2n){border-right:1px solid var(--border)} .kpi:last-child{border-right:0}
}
@media (max-width:639.98px){
  .ph .btn-primary{width:40px;padding:0;justify-content:center}
  .ph .btn-primary .lbl{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
  .att-row{grid-template-columns:28px minmax(0,1fr);grid-template-areas:"n t" "n s" "n a";gap:0 12px;padding:12px 16px}
  .att-row .n{align-self:start;font-size:22px;line-height:28px;text-align:left}
  .att-row b{align-self:end;padding-top:4px}
  .att-row .btn{justify-self:start;height:36px;margin-top:10px}
  .kpi .d .vs{display:block}
  .kpis{grid-template-columns:1fr 1fr;grid-template-rows:auto auto}
  .kpi{padding:14px 16px}
  .kpi:nth-child(2n){border-right:0} .kpi:nth-child(-n+2){border-bottom:1px solid var(--border)}
  .kpi .v{font-size:22px;line-height:28px}
  .legend{display:none}
  .plot{padding:0 6px 0 2px}
  .plot .mid{display:none} .plot .narrow{display:block}
  .mixwrap{padding:12px 16px 0}
  .mix{flex-direction:column}
  .ro-row{padding:10px 16px}
  .legend-sm{display:flex}
}
.legend-sm{display:none;gap:14px;padding:0 16px 6px;font-size:12px;color:var(--text-secondary)}
.legend-sm i{display:inline-block;width:14px;height:2px;background:var(--accent);vertical-align:middle;margin-right:6px}
.legend-sm i.prev{background:none;border-top:2px dashed var(--border-strong);height:0}
"""

CUR = [9.2,11.8,10.4,14.1,12.6,8.9,15.2,16.8,13.9,12.2,17.4,18.9,14.6,13.1,19.6,21.3,16.2,15.4,20.8,23.5,18.1,17.0,22.6,24.9,19.7,18.3,25.8,27.4,21.6,23.9]
PREV= [8.1,9.6,9.9,11.2,10.8,8.2,12.4,13.0,11.6,10.9,13.8,15.1,12.0,11.4,15.3,16.6,13.8,12.9,16.4,17.9,14.6,14.0,17.2,18.8,15.9,15.1,19.0,20.4,17.3,18.2]

def chart_svg(w, h, cls, ticks, fs=11):
    """Plain line chart. Colors come from CSS classes so one SVG serves light and dark; the viewBox
    lets it scale to the panel width (two variants so the labels stay readable on a phone)."""
    left, right, top, bot = 50, 6, 8, 24
    pw, ph = w-left-right, h-top-bot
    ymax = 30
    def x(i): return left+i*pw/(len(CUR)-1)
    def y(v): return top+ph-(v/ymax)*ph
    def pts(a): return ' '.join(f'{x(i):.1f},{y(v):.1f}' for i,v in enumerate(a))
    g = ''
    for v in (0,10,20,30):
        g += f'<line class="cg-grid" x1="{left}" x2="{w-right}" y1="{y(v):.1f}" y2="{y(v):.1f}" stroke-width="1"/>'
        g += f'<text class="cg-t num" x="{left-8}" y="{y(v)+4:.1f}" text-anchor="end" font-size="{fs}">{"Rs "+str(v)+"k" if v else "0"}</text>'
    for i,d in ticks:
        anchor = "end" if i==29 else "middle" if i else "start"
        g += f'<text class="cg-t" x="{x(i):.1f}" y="{h-6}" text-anchor="{anchor}" font-size="{fs}">{d}</text>'
    return f'''<svg class="{cls}" viewBox="0 0 {w} {h}" role="img" aria-label="Revenue per day, last 30 days against the 30 days before. Highest day Rs 27,400 on 15 December.">
{g}
<polyline class="cg-prev" points="{pts(PREV)}" fill="none" stroke-width="1.5" stroke-dasharray="4 4"/>
<polyline class="cg-cur" points="{pts(CUR)}" fill="none" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
<circle class="cg-dot" cx="{x(29):.1f}" cy="{y(CUR[-1]):.1f}" r="3.5" stroke-width="2"/>
</svg>'''

def chart():
    wide = chart_svg(620, 330, 'wide', [(0,'18 Nov'),(7,'25 Nov'),(14,'2 Dec'),(21,'9 Dec'),(29,'17 Dec')])
    mid = chart_svg(760, 280, 'mid', [(0,'18 Nov'),(7,'25 Nov'),(14,'2 Dec'),(21,'9 Dec'),(29,'17 Dec')])
    narrow = chart_svg(350, 200, 'narrow', [(0,'18 Nov'),(14,'2 Dec'),(29,'17 Dec')], fs=11)
    return wide + mid + narrow

def overview(theme=None):
    att = [
        ('3','warn','Bank transfers to confirm', f'{npr(14600)} waiting, the oldest since Monday','Review'),
        ('5','acc','COD orders to pack for today’s pickup', f'Courier picks up at 3:00 PM, {npr(17450)} to collect','Print labels'),
        ('4','warn','Variants low on stock','Dhaka topi, Indigo, size M has 2 left, and 3 more','Restock'),
        ('2','dang','Deliveries refused at the door', f'Parcels are coming back, {npr(4030)} not collected','View orders'),
    ]
    att_html = ''.join(f'<div class="att-row"><div class="n num {c}">{n}</div><b>{t}</b><span class="s num">{d}</span>'
                       f'<a class="btn" href="#">{a}</a></div>' for n,c,t,d,a in att)
    kpis = [
        ('', 'Revenue', npr(482350), ['<span class="up">+12.4%</span><span class="vs"> on the previous 30 days</span>']),
        ('', 'Orders', '186', ['<span class="up">+9</span><span class="vs"> on the previous 30 days</span>']),
        ('', 'Average order', npr(2593), ['<span class="down">−1.8%</span><span class="vs"> on the previous 30 days</span>']),
        ('cod', 'Cash still to collect', npr(38200), ['17 parcels out with couriers', f'{npr(21600)} courier payout Monday']),
    ]
    kpi_html = ''.join(f'<div class="kpi {c}"><div class="l">{icon("cash",14) if c else ""}{l}</div><div class="v num">{v}</div>'
                       + ''.join(f'<div class="d num">{d}</div>' for d in ds) + '</div>' for c,l,v,ds in kpis)
    recent = [
        ('Sita Karki','#1042','Lalitpur','4 min ago',3300,'To collect','b-warning'),
        ('Ram Tamang','#1041','Bhaktapur','26 min ago',1150,'Paid','b-success'),
        ('Anjali Gurung','#1040','Kaski','1 h ago',6850,'Awaiting transfer','b-info'),
        ('Bikash Thapa','#1039','Kathmandu','2 h ago',2400,'To collect','b-warning'),
        ('Nisha Rai','#1038','Dharan','3 h ago',4200,'Paid','b-success'),
        ('Suman Maharjan','#1037','Kirtipur','5 h ago',1780,'Refused','b-danger'),
        ('Pooja Adhikari','#1036','Chitwan','5 h ago',5650,'To collect','b-warning'),
    ]
    ro = ''.join(f'<div class="ro-row"><div><span class="who">{n}</span><div class="meta num">{o}, {city}, {t}</div></div>'
                 f'<div><div class="amt num">{npr(a)}</div><div class="st"><span class="badge {bc}">{s}</span></div></div></div>'
                 for n,o,city,t,a,s,bc in recent)
    legend = '<span><i></i>Last 30 days</span><span><i class="prev"></i>Previous 30 days</span>'
    content = f'''
<div class="ph"><div><h1>Overview</h1><p>Thursday, 17 December. Figures compare the last 30 days with the 30 days before.</p></div>
 <div class="acts"><div class="seg" role="group" aria-label="Period"><span>Today</span><span>7 days</span><span class="on">30 days</span><span>90 days</span></div>
 <a class="btn btn-primary" href="#" aria-label="Add product">{icon('plus')}<span class="lbl">Add product</span></a></div></div>
<div class="grid1">
 <section class="panel att"><div class="panel-h"><h2>Needs attention</h2><span class="badge b-neutral num">14 tasks</span><a class="more" href="#">All tasks</a></div>{att_html}</section>
 <section class="panel kpis" aria-label="Key figures, last 30 days">{kpi_html}</section>
</div>
<div class="grid2">
 <section class="panel chart"><div class="panel-h"><h2>Revenue per day</h2><div class="legend">{legend}</div></div>
  <div class="legend-sm">{legend}</div>
  <div class="plot">{chart()}</div>
  <div class="mixwrap"><h3>How customers paid</h3>
   <div class="bar"><span style="width:64%;background:var(--accent)"></span><span style="width:36%;background:var(--border-strong)"></span></div>
   <div class="mix num"><span><i style="background:var(--accent)"></i><b>64%</b> cash on delivery, {npr(308700)}</span><span><i style="background:var(--border-strong)"></i><b>36%</b> bank transfer, {npr(173650)}</span></div></div>
 </section>
 <section class="panel"><div class="panel-h"><h2>Recent orders</h2><a class="more" href="#">View all orders</a></div>{ro}</section>
</div>
<div class="sample-flag">Mockup with sample data</div>'''
    return page('Overview, dashboard mockup', SHELL_CSS+OV_CSS, shell('Overview', content), 1440, 900, theme)


def build():
    return overview(None)
