from common import icon, npr, page
from shell import SHELL_CSS, shell

# ---------------------------------------------------------------- orders
# Layout: from 1200 px the table sits beside the order sheet on the right.
# 768 to 1199 px: table only. Below 768 px the same rows restyle into a stacked
# list of order cards, filters scroll sideways as chips, and the sheet is hidden
# (on a phone the order opens as its own full-screen view instead).
OR_CSS = """
.or-ph{display:flex;align-items:flex-end;gap:12px;margin-bottom:14px}
.or-ph h1{font-size:24px;line-height:32px;font-weight:600;letter-spacing:-0.01em;margin:0;display:flex;align-items:center;gap:10px}
.or-ph p{margin:2px 0 0;color:var(--text-secondary);font-size:13px;display:flex;align-items:center;gap:6px}
.or-ph p .ic{color:var(--text-muted);flex:none}
.or-ph p b{color:var(--text-primary);font-weight:600}
.or-ph .acts{margin-left:auto;display:flex;gap:8px;align-items:center}
.or-flag{font-size:11px;line-height:16px;font-weight:400;letter-spacing:0;color:var(--text-muted);border:1px solid var(--border);border-radius:6px;padding:1px 7px;background:var(--surface);white-space:nowrap}

.or-bar{display:flex;align-items:flex-end;gap:12px;border-bottom:1px solid var(--border);margin-bottom:12px}
.views{display:flex;gap:2px;min-width:0}
.views a{display:flex;gap:6px;white-space:nowrap;align-items:center;padding:6px 10px 10px;color:var(--text-secondary);font-weight:500;border-bottom:2px solid transparent;margin-bottom:-1px}
.views a.on{color:var(--text-primary);border-bottom-color:var(--accent)}
.views a .c{font-size:12px;color:var(--text-muted)}
.views a.on .c{color:var(--text-secondary)}
.or-search{margin-left:auto;margin-bottom:8px;height:32px;border:1px solid var(--border-strong);border-radius:8px;background:var(--surface);display:flex;align-items:center;gap:8px;padding:0 10px;color:var(--text-muted);width:220px;flex:none;white-space:nowrap;font-size:13px}

.payf{display:flex;align-items:center;gap:6px;margin-bottom:10px}
.payf .lbl{font-size:13px;color:var(--text-secondary);margin-right:2px;white-space:nowrap}
.pchips{display:flex;gap:6px;min-width:0}
.pchip{height:30px;border:1px solid var(--border-strong);border-radius:999px;display:inline-flex;align-items:center;gap:6px;padding:0 5px 0 10px;font-size:13px;font-weight:500;color:var(--text-primary);background:var(--surface);white-space:nowrap;flex:none}
.pchip .ic{color:var(--text-muted)}
.pchip .n{font-size:12px;font-weight:500;color:var(--text-secondary);min-width:20px;height:20px;line-height:20px;text-align:center;border-radius:10px;background:var(--neutral-subtle);padding:0 6px}
.pchip.on{background:var(--accent-subtle);border-color:var(--accent)}
.pchip.on .ic{color:var(--accent)}
.pchip.on .n{background:var(--surface);color:var(--text-primary)}
.payf .sort{margin-left:auto;font-size:13px;height:30px;padding:0 6px 0 10px}

.bulk{display:flex;align-items:center;gap:6px;min-height:42px;padding:5px 6px 5px 12px;background:var(--surface);border:1px solid var(--accent);border-radius:10px;margin-bottom:10px;box-shadow:0 0 0 3px var(--accent-subtle)}
.bulk .sel{font-weight:600;white-space:nowrap;margin-left:4px}
.bulk .sum{color:var(--text-secondary);font-size:13px;margin-right:6px;white-space:nowrap}
.bulk .btn{height:30px;font-size:13px;padding:0 10px}
.bulk .end{padding:0 8px}
/* Light theme: the warning token on its subtle fill is about 4.2:1; darken badge text to pass 4.5:1. */
:root:not([data-theme="dark"]) .b-warning{color:oklch(0.50 0.12 68)}
.bulk .end{margin-left:auto}
.bulk .acts{display:flex;gap:6px}
.bulk .m{display:none}

.otable{width:100%;border-collapse:separate;border-spacing:0;background:var(--surface);border:1px solid var(--border);border-radius:12px;overflow:hidden;font-size:13px;table-layout:fixed}
.otable th{text-align:left;font-weight:500;color:var(--text-secondary);font-size:12px;height:34px;padding:0 8px;background:var(--surface-sunken);border-bottom:1px solid var(--border);white-space:nowrap}
.otable th .ic{vertical-align:-3px;color:var(--text-muted)}
.otable td{height:46px;padding:0 8px;vertical-align:middle;border-bottom:1px solid var(--border);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.otable tr:last-child td{border-bottom:0}
.otable td.r,.otable th.r{text-align:right}
.otable th:first-child,.otable td:first-child{padding-left:12px}
.otable th:last-child,.otable td:last-child{padding-right:14px}
.otable tr.sel td,.otable tr.open td{background:var(--accent-subtle)}
.otable tr.open td:first-child{box-shadow:inset 3px 0 0 var(--accent)}
.cb{width:16px;height:16px;border:1.5px solid var(--border-strong);border-radius:4px;display:inline-flex;align-items:center;justify-content:center;background:var(--surface);vertical-align:middle;flex:none}
.cb.on{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
.cb.mixed{background:var(--accent);border-color:var(--accent)}
.cb.mixed::after{content:"";width:8px;height:2px;background:var(--on-accent);border-radius:1px}
.l1{display:block;line-height:18px;color:var(--text-primary);overflow:hidden;text-overflow:ellipsis}
.l2{display:block;line-height:16px;font-size:12px;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis}
.c-ord .l1{font-weight:600}
.c-cust .l1{font-weight:500}
.c-cust .l2{color:var(--text-secondary)}
.c-tot .l1{font-weight:600}
.pay{display:flex;align-items:center;gap:8px}
.pay .ps{min-width:0}
.pay .badge{height:20px;line-height:20px;font-size:12px;padding:0 8px}
.pay .pm{display:flex;align-items:center;gap:5px;margin-top:2px}
.pay .pm .ic{flex:none}
.pay .confirm{margin-left:auto;height:28px;padding:0 10px 0 8px;font-size:12px;gap:5px;color:var(--text-primary)}
.pay .confirm svg{width:14px;height:14px;color:var(--success)}
.ful .badge{height:20px;line-height:20px}
.tnote{display:flex;justify-content:space-between;color:var(--text-secondary);font-size:13px;margin-top:10px}

.sheet{position:fixed;top:0;right:0;height:100vh;width:384px;z-index:10;background:var(--surface);box-shadow:var(--shadow-sheet);display:flex;flex-direction:column}
.sh-h{padding:18px 20px 14px;border-bottom:1px solid var(--border)}
.sh-h .top{display:flex;align-items:center;gap:8px}
.sh-h h2{margin:0;font-size:18px;line-height:28px;font-weight:600}
.sh-h .top .x{margin-left:auto;color:var(--text-muted);display:flex;gap:12px}
.sh-h p{margin:2px 0 10px;color:var(--text-secondary);font-size:13px}
.sh-h .st{display:flex;gap:6px;flex-wrap:wrap}
.sh-b{padding:4px 20px;flex:1;overflow:auto}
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
.collect{display:flex;align-items:flex-start;gap:10px;padding:9px 12px;border-radius:8px;background:var(--warning-subtle);font-size:13px;line-height:19px}
.collect .ic{color:var(--warning);margin-top:2px;flex:none}
.collect small{display:block;color:var(--text-secondary);font-size:12px;line-height:16px;margin-top:2px}
.tl{position:relative;padding-left:18px}
.tl div{position:relative;font-size:13px;line-height:18px;margin-bottom:9px}
.tl div::before{content:"";position:absolute;left:-18px;top:5px;width:8px;height:8px;border-radius:50%;background:var(--border-strong)}
.tl div.now::before{background:var(--accent)}
.tl::before{content:"";position:absolute;left:3.5px;top:8px;bottom:14px;width:1px;background:var(--border)}
.tl small{color:var(--text-muted);font-size:12px;margin-left:6px}
.sh-f{border-top:1px solid var(--border);padding:12px 20px;display:flex;gap:8px;background:var(--surface)}
.sh-f .btn-primary{margin-left:auto}

@media (min-width:1200px){
  .main.with-sheet{padding-right:408px}
}
/* Below 1200 px there is no room for the sheet beside the table. */
@media (max-width:1199.98px){
  .sheet{display:none}
}

/* Phone and small tablet: rows become order cards. */
@media (max-width:767.98px){
  .or-ph{align-items:flex-start;flex-wrap:wrap;gap:12px;margin-bottom:12px}
  .or-ph>div:first-child{flex:1 1 100%}
  .or-ph h1{justify-content:space-between}
  .or-ph p{align-items:flex-start}
  .or-ph p .ic{margin-top:3px}
  .or-ph .acts{margin-left:0;flex:1 1 100%}
  .or-ph .acts .exp{display:none}
  .or-ph .acts .btn-primary{height:40px;flex:1;justify-content:center}
  .or-bar{flex-direction:column;align-items:stretch;gap:0;border-bottom:0;margin-bottom:10px}
  .views{overflow-x:auto;scrollbar-width:none;border-bottom:1px solid var(--border);margin:0 -16px 12px;padding:0 8px}
  .views::-webkit-scrollbar{display:none}
  .views a{padding:8px 10px 11px}
  .or-search{width:auto;margin:0;height:40px;font-size:16px}
  .payf{margin:0 -16px 12px}
  .payf .lbl,.payf .sort{display:none}
  .pchips{overflow-x:auto;scrollbar-width:none;padding:0 16px;flex:1}
  .pchips::-webkit-scrollbar{display:none}
  .pchip{height:36px;padding:0 6px 0 12px}
  .bulk{flex-wrap:wrap;padding:8px 8px 8px 12px;gap:8px}
  .bulk .sum{margin-right:0}
  .bulk .end{height:32px}
  .bulk .acts{order:3;width:100%;display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px}
  .bulk .acts .btn{height:40px;justify-content:center;padding:0 6px;font-size:13px}
  .bulk .acts .d,.bulk .acts .ic{display:none}
  .bulk .acts .m{display:inline}
  .otable,.otable tbody{display:block;table-layout:auto}
  .otable thead{display:none}
  .otable tr{display:grid;grid-template-columns:24px minmax(0,1fr) auto;grid-template-areas:"cb ord tot" "cb cust ful" "cb pay pay";column-gap:8px;row-gap:4px;padding:12px 14px 12px 12px;border-bottom:1px solid var(--border)}
  .otable tr:last-child{border-bottom:0}
  .otable td,.otable td:first-child,.otable td:last-child{display:block;height:auto;padding:0;border:0;background:none !important;box-shadow:none !important;overflow:visible;white-space:normal}
  .otable tr.sel,.otable tr.open{background:var(--accent-subtle)}
  .otable tr.open{box-shadow:inset 3px 0 0 var(--accent)}
  .c-cb{grid-area:cb;padding-top:2px !important}
  .c-ord{grid-area:ord;display:flex !important;align-items:baseline;gap:8px}
  .c-ord .l1{font-size:15px;line-height:20px}
  .c-cust{grid-area:cust;min-width:0}
  .c-cust .l1{font-size:14px;line-height:20px}
  .c-cust .l2{font-size:13px;line-height:18px}
  .c-tot{grid-area:tot}
  .c-tot .l1{font-size:15px;line-height:20px}
  .c-tot .l2{display:none}
  .c-ful{grid-area:ful;text-align:right;align-self:start;padding-top:2px !important}
  .c-pay{grid-area:pay;margin-top:6px}
  .pay{justify-content:space-between;background:var(--surface-sunken);border-radius:8px;padding:6px 6px 6px 8px;min-height:44px}
  .otable tr.sel .pay,.otable tr.open .pay{background:var(--surface)}
  .pay .ps{display:flex;align-items:center;gap:4px 8px;flex-wrap:wrap}
  .pay .pm{margin-top:0}
  .pay .confirm{height:32px;font-size:13px;padding:0 10px 0 8px;flex:none}
  .tnote{flex-direction:column;gap:2px}
}
"""


def thumb(c1, c2):
    return (f'<svg width="40" height="40" viewBox="0 0 40 40"><rect width="40" height="40" fill="{c1}"/>'
            f'<path d="M0 10 10 0 20 10 30 0 40 10M0 30 10 20 20 30 30 20 40 30" stroke="{c2}" stroke-width="3" fill="none"/>'
            f'<path d="M0 20h40" stroke="oklch(0.95 0.01 80)" stroke-width="2"/></svg>')


# Payment method and payment status are separate fields.
METHOD = {'cod': ('cash', 'Cash on delivery'), 'bank': ('bank', 'Bank transfer')}


def pay_status(method, state, total):
    """The status label says what the merchant has to do next."""
    if state == 'paid':
        return 'Paid', 'b-success'
    if method == 'cod':
        return f'Collect {npr(total)}', 'b-warning'
    return 'Awaiting transfer', 'b-info'


def orders(theme=None):
    # Sample data only. Matches the overview mockup: 3 bank transfers to confirm worth Rs 14,600,
    # the oldest since Monday 14 Dec; 5 cash-on-delivery orders still to pack for the 3:00 PM pickup.
    rows = [
        # sel, open, order, name, district, phone end, placed, method, pay state, fulfilment, items, total
        (1, 1, '#1042', 'Sita Karki',      'Lalitpur',  '120', '2:41 PM',   'cod',  'due',  'pack',   2, 3300),
        (1, 0, '#1039', 'Bikash Thapa',    'Kathmandu', '348', '12:05 PM',  'cod',  'due',  'pack',   1, 2400),
        (1, 0, '#1036', 'Pooja Adhikari',  'Chitwan',   '517', '9:18 AM',   'cod',  'due',  'pack',   3, 5650),
        (0, 0, '#1040', 'Anjali Gurung',   'Kaski',     '262', '1:47 PM',   'bank', 'due',  'pack',   4, 6850),
        (0, 0, '#1035', 'Kiran Shahi',     'Rupandehi', '905', 'Yesterday', 'bank', 'due',  'pack',   1, 1450),
        (0, 0, '#1033', 'Rojina Lama',     'Kathmandu', '431', 'Yesterday', 'bank', 'paid', 'pack',   2, 4100),
        (0, 0, '#1031', 'Dipesh K.C.',     'Lalitpur',  '076', '15 Dec',    'cod',  'due',  'packed', 1, 1150),
        (0, 0, '#1030', 'Sarita Bhandari', 'Morang',    '689', '15 Dec',    'bank', 'paid', 'packed', 2, 3900),
        (0, 0, '#1028', 'Manish Joshi',    'Makwanpur', '154', '14 Dec',    'cod',  'due',  'pack',   1, 2250),
        (0, 0, '#1027', 'Laxmi Dahal',     'Dhanusha',  '813', '14 Dec',    'bank', 'due',  'pack',   2, 6300),
        (0, 0, '#1025', 'Prakash Bista',   'Kailali',   '297', '13 Dec',    'cod',  'due',  'pack',   1, 1780),
        (0, 0, '#1024', 'Sunita Magar',    'Palpa',     '562', '13 Dec',    'bank', 'paid', 'pack',   3, 5200),
    ]
    n_all = len(rows)
    n_cod = sum(r[7] == 'cod' and r[8] == 'due' for r in rows)
    to_confirm = [r for r in rows if r[7] == 'bank' and r[8] == 'due']
    n_bank = len(to_confirm)
    n_paid = sum(r[8] == 'paid' for r in rows)
    n_cod_to_pack = sum(r[7] == 'cod' and r[8] == 'due' and r[9] == 'pack' for r in rows)
    sel = [r for r in rows if r[0]]
    sel_total = sum(r[11] for r in sel)
    # Keep the numbers in step with the sidebar count (12) and the overview's "Needs attention" block.
    assert (n_all, n_cod, n_bank, n_paid, n_cod_to_pack) == (12, 6, 3, 3, 5)
    assert sum(r[11] for r in to_confirm) == 14600 and sel_total == 11350

    trs = ''
    for s, op, o, n, dist, ph, d, m, st, fu, it, tot in rows:
        cls = 'open' if op else ('sel' if s else '')
        cb = f'<span class="cb on">{icon("check",12,2.5)}</span>' if s else '<span class="cb"></span>'
        label, bcls = pay_status(m, st, tot)
        mic, mlabel = METHOD[m]
        confirm = (f'<a class="btn confirm" href="#">{icon("check",14,2.25)}Confirm received</a>'
                   if m == 'bank' and st == 'due' else '')
        ful = ('<span class="badge b-neutral">To pack</span>' if fu == 'pack'
               else '<span class="badge b-accent">Packed</span>')
        trs += (f'<tr class="{cls}">'
                f'<td class="c-cb">{cb}</td>'
                f'<td class="c-ord num"><span class="l1">{o}</span><span class="l2">{d}</span></td>'
                f'<td class="c-cust"><span class="l1">{n}</span><span class="l2 num">{dist}, 98XX-XXX-{ph}</span></td>'
                f'<td class="c-pay"><div class="pay"><div class="ps"><span class="badge {bcls} num">{label}</span>'
                f'<span class="l2 pm">{icon(mic,13)}{mlabel}</span></div>{confirm}</div></td>'
                f'<td class="c-ful ful">{ful}</td>'
                f'<td class="c-tot r num"><span class="l1">{npr(tot)}</span><span class="l2">{it} item{"s" if it > 1 else ""}</span></td>'
                f'</tr>')

    sheet = f'''<aside class="sheet" aria-label="Order 1042">
 <div class="sh-h"><div class="top"><h2 class="num">Order #1042</h2>
   <span class="x">{icon('more',18)}{icon('x',18)}</span></div>
  <p class="num">Placed today at 2:41 PM on the storefront</p>
  <div class="st"><span class="badge b-warning num">Collect {npr(3300)}</span><span class="badge b-neutral">To pack</span></div></div>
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
  </div>
  <div class="sh-sec"><h3>Payment</h3>
   <div class="collect">{icon('cash',16)}<div>Cash on delivery: the rider collects <b class="num">{npr(3300)}</b> at the door.<small>Mark it paid when the courier settles the cash with you.</small></div></div>
  </div>
  <div class="sh-sec"><h3>Activity</h3><div class="tl">
   <div class="now">Order placed by the customer<small>2:41 PM</small></div>
   <div>Confirmation SMS sent to the customer<small>2:41 PM</small></div>
   <div>Stock reserved for 2 items<small>2:41 PM</small></div></div></div>
 </div>
 <div class="sh-f"><a class="btn" href="#">{icon('print')}Print label</a><a class="btn btn-primary" href="#">{icon('check')}Mark as packed</a></div>
</aside>'''

    chips = [
        (True,  None,    'All payments', n_all),
        (False, 'cash',  'Cash on delivery', n_cod),
        (False, 'bank',  'Bank transfer to confirm', n_bank),
        (False, 'check', 'Paid', n_paid),
    ]
    chips_html = ''.join(
        f'<a class="pchip{" on" if on else ""}" href="#" role="radio" aria-checked="{"true" if on else "false"}">'
        f'{icon(ic,14) if ic else ""}{lab}<span class="n num">{c}</span></a>' for on, ic, lab, c in chips)

    content = f'''
<div class="or-ph"><div><h1>Orders <span class="or-flag">Mockup with sample data</span></h1>
  <p class="num">{icon('truck',14)}<span><b>{n_all} to ship.</b> Courier pickup today at 3:00 PM</span></p></div>
 <div class="acts"><a class="btn exp" href="#">{icon('download')}Export CSV</a><a class="btn btn-primary" href="#">{icon('plus')}Create order</a></div></div>
<div class="or-bar">
 <nav class="views" aria-label="Order views"><a href="#">All <span class="c num">186</span></a><a class="on" href="#">Unfulfilled <span class="c num">{n_all}</span></a><a href="#">Out for delivery <span class="c num">17</span></a><a href="#">Delivered</a><a href="#">Returns <span class="c num">2</span></a></nav>
 <div class="or-search">{icon('search',15)}Order, name or phone</div>
</div>
<div class="payf"><span class="lbl">Payment</span><div class="pchips" role="radiogroup" aria-label="Payment">{chips_html}</div>
</div>
<div class="bulk"><span class="cb mixed"></span><span class="sel num">{len(sel)} selected</span><span class="sum num">{npr(sel_total)} to collect</span>
 <div class="acts"><a class="btn" href="#">{icon('check')}<span class="d">Mark as packed</span><span class="m">Mark packed</span></a><a class="btn" href="#">{icon('print')}Print labels</a><a class="btn" href="#">{icon('truck')}<span class="d">Book courier pickup</span><span class="m">Book pickup</span></a></div>
 <a class="btn btn-quiet end" href="#">Clear</a></div>
<table class="otable"><colgroup><col style="width:38px"><col style="width:78px"><col style="width:186px"><col><col style="width:90px"><col style="width:86px"></colgroup>
<thead><tr><th><span class="cb mixed"></span></th><th>Order {icon("chev",13)}</th><th>Customer</th><th>Payment</th><th>Fulfilment</th><th class="r">Total</th></tr></thead><tbody>{trs}</tbody></table>
<div class="tnote num"><span>{n_all} of {n_all} unfulfilled orders</span><span>{n_cod_to_pack} cash on delivery orders still to pack for today’s pickup</span></div>
{sheet}'''
    return page('Orders, dashboard mockup', SHELL_CSS + OR_CSS,
                shell('Orders', content).replace('<main class="main">', '<main class="main with-sheet">'),
                1440, 900, theme)


def build():
    return orders(None)
