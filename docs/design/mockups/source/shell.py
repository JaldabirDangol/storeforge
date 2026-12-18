"""Dashboard shell: sidebar, phone top bar and tab bar, page header and shared panel styles.
Owned by the overview workstream. Responsive: the 240 px sidebar is fixed from 1024 px up; below that it
becomes a drawer opened from the top bar's menu button (CSS only, a checkbox toggle), and below 640 px a
bottom tab bar carries the four sections an owner opens most on a phone."""
from common import icon, npr, page

SHELL_CSS = """
.app{display:flex;min-height:100vh}
.side{width:240px;flex:none;background:var(--surface-sunken);border-right:1px solid var(--border);display:flex;flex-direction:column;padding:12px 12px 14px;
  position:sticky;top:0;height:100vh;overflow-y:auto}
.store{display:flex;align-items:center;gap:10px;padding:6px 8px;border-radius:8px;min-width:0}
.store>div:not(.logo){min-width:0}
.logo{width:28px;height:28px;flex:none;border-radius:7px;background:oklch(0.42 0.11 35);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:650;font-size:13px}
.store b{display:block;font-weight:600;font-size:14px;line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.store span{display:block;font-size:12px;line-height:16px;color:var(--text-secondary)}
.store .ic{margin-left:auto;color:var(--text-muted);flex:none}
.cmdk{margin:12px 0 10px;height:32px;border:1px solid var(--border);background:var(--surface);border-radius:8px;display:flex;align-items:center;gap:8px;padding:0 8px 0 10px;color:var(--text-muted);font-size:13px}
.cmdk kbd{margin-left:auto;font:500 11px/16px Inter,sans-serif;color:var(--text-secondary);border:1px solid var(--border);border-radius:4px;padding:0 5px;background:var(--surface-sunken)}
.nav a{display:flex;align-items:center;gap:10px;height:34px;padding:0 10px;border-radius:7px;color:var(--text-secondary);font-weight:500}
.nav a .ic{color:var(--text-muted);flex:none}
.nav a .x{margin-left:-4px}
.nav a.on{background:var(--accent-subtle);color:var(--text-primary)}
.nav a.on .ic{color:var(--accent)}
.nav .count{margin-left:auto;font-size:12px;color:var(--text-secondary)}
.nav .sep{height:1px;background:var(--border);margin:10px 4px}
.navlabel{font-size:12px;color:var(--text-muted);padding:0 10px;margin:4px 0 4px}
.side .foot{margin-top:auto;border-top:1px solid var(--border);padding-top:12px;display:flex;align-items:center;gap:10px;font-size:13px}
.avatar{width:28px;height:28px;flex:none;border-radius:50%;background:var(--neutral-subtle);color:var(--text-secondary);display:flex;align-items:center;justify-content:center;font-weight:600;font-size:12px;border:1px solid var(--border)}
.side .foot small{display:block;color:var(--text-muted);font-size:12px;line-height:16px}
.side .side-close{display:none}
.main{flex:1;min-width:0;padding:22px 32px 40px;position:relative}
.ph{display:flex;align-items:flex-end;gap:12px;margin-bottom:18px}
.ph h1{font-size:24px;line-height:32px;font-weight:600;letter-spacing:-0.01em;margin:0}
.ph p{margin:2px 0 0;color:var(--text-secondary);font-size:13px}
.ph .acts{margin-left:auto;display:flex;gap:8px;align-items:center}
.seg{display:inline-flex;border:1px solid var(--border-strong);border-radius:8px;overflow:hidden;height:32px}
.seg span{padding:0 11px;display:flex;white-space:nowrap;align-items:center;justify-content:center;font-weight:500;color:var(--text-secondary);border-right:1px solid var(--border)}
.seg span:last-child{border-right:0}
.seg span.on{background:var(--surface-sunken);color:var(--text-primary);box-shadow:inset 0 -2px 0 var(--accent)}
.ch-d{display:none} [data-theme="dark"] .ch-l{display:none} [data-theme="dark"] .ch-d{display:block}
.panel{background:var(--surface);border:1px solid var(--border);border-radius:12px;min-width:0}
.panel-h{display:flex;align-items:center;gap:8px;padding:14px 18px 10px}
.panel-h h2{font-size:15px;line-height:20px;font-weight:600;margin:0}
.panel-h .more{margin-left:auto;font-size:13px;font-weight:500;white-space:nowrap}

/* phone chrome, hidden on desktop */
.navt{position:absolute;opacity:0;width:1px;height:1px;pointer-events:none}
.topbar,.tabbar,.scrim{display:none}
.iconbtn{width:40px;height:40px;flex:none;display:inline-flex;align-items:center;justify-content:center;border-radius:8px;color:var(--text-secondary);cursor:pointer}
.navt:focus-visible ~ .app .topbar label.iconbtn{outline:2px solid var(--accent);outline-offset:2px}

@media (max-width:1023.98px){
  .app{display:block}
  .topbar{display:flex;align-items:center;gap:4px;position:sticky;top:0;z-index:20;height:56px;padding:0 8px 0 16px;
    background:var(--surface);border-bottom:1px solid var(--border)}
  .topbar .store{padding:0;flex:1}
  .topbar .store b{font-size:15px}
  .side{position:fixed;z-index:40;left:0;top:0;bottom:0;height:auto;width:280px;max-width:86vw;box-shadow:var(--shadow-sheet);
    transform:translateX(-100%);visibility:hidden;transition:transform 250ms cubic-bezier(0.23,1,0.32,1),visibility 0s 250ms}
  .side .nav a{height:44px}
  .side .side-close{display:inline-flex;margin-left:auto;margin-right:-6px}
  .side .store .ic.chev{display:none}
  .scrim{position:fixed;inset:0;z-index:30;background:rgba(10,12,16,0.36)}
  .navt:checked ~ .app .side{transform:none;visibility:visible;transition:transform 250ms cubic-bezier(0.23,1,0.32,1)}
  .navt:checked ~ .app .scrim{display:block}
  .main{padding:20px 24px 32px}
}
@media (max-width:639.98px){
  .main{padding:16px 16px 92px}
  .ph{flex-wrap:wrap;align-items:flex-start;margin-bottom:16px}
  .ph>div:first-child{flex:1 1 100%}
  .ph .acts{margin-left:0;flex:1 1 100%}
  .ph .acts .btn,.seg{height:40px}
  .seg{flex:1}
  .seg span{flex:1;padding:0 6px}
  .panel-h{padding:14px 16px 10px}
  .tabbar{display:grid;grid-template-columns:repeat(4,1fr);position:fixed;z-index:20;left:0;right:0;bottom:0;height:64px;
    padding:0 4px;background:var(--surface);border-top:1px solid var(--border)}
  .tabbar a{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;
    font-size:12px;line-height:16px;font-weight:500;color:var(--text-secondary)}
  .tabbar a .ic{color:var(--text-muted)}
  .tabbar a.on{color:var(--text-primary)}
  .tabbar a.on .ic{color:var(--accent)}
  .tabbar a.on::before{content:"";position:absolute;top:-1px;left:28%;right:28%;height:2px;border-radius:0 0 2px 2px;background:var(--accent)}
  .tabbar .tc{position:absolute;top:7px;left:calc(50% + 6px);min-width:18px;height:16px;padding:0 5px;border-radius:999px;
    background:var(--accent);color:var(--on-accent);font-size:11px;line-height:16px;font-weight:600;text-align:center}
  .sample-flag{bottom:74px}
}
@media (prefers-reduced-motion:reduce){ .side{transition:opacity 100ms linear !important} }
"""

NAV = [('home','Overview',None),('orders','Orders','12'),('box','Products','64'),('stack','Inventory',None),
       ('users','Customers',None),('tag','Discounts',None),('chart','Analytics',None)]
# Sections an owner opens most from a phone; everything else is in the drawer.
TABS = ['Overview', 'Orders', 'Products', 'Customers']

def shell(active, content):
    items = ''.join(
        f'<a class="{"on" if label==active else ""}" href="#"{" aria-current=page" if label==active else ""}>{icon(ic)}{label}'
        f'{f"<span class=count num>{c}</span>" if c else ""}</a>' for ic,label,c in NAV)
    tabs = ''.join(
        f'<a class="{"on" if label==active else ""}" href="#">{icon(ic,20)}{label}'
        f'{f"<span class=tc num>{c}</span>" if c and label=="Orders" else ""}</a>'
        for ic,label,c in NAV if label in TABS)
    return f'''<input type="checkbox" id="navt" class="navt" aria-label="Open navigation">
<div class="app">
<header class="topbar">
 <div class="store"><div class="logo">H</div><div><b>Himal Thread Co.</b></div></div>
 <a class="iconbtn" href="#" aria-label="Search">{icon('search',20)}</a>
 <label class="iconbtn" for="navt" aria-label="Menu">{icon('menu',20)}</label>
</header>
<label class="scrim" for="navt" aria-hidden="true"></label>
<aside class="side">
 <div class="store"><div class="logo">H</div><div><b>Himal Thread Co.</b><span>himalthread.com.np</span></div>{icon('chev',14,cls='chev')}
  <label class="iconbtn side-close" for="navt" aria-label="Close menu">{icon('x',18)}</label></div>
 <div class="cmdk">{icon('search',15)}Search or jump to<kbd>Ctrl K</kbd></div>
 <nav class="nav" aria-label="Main">{items}<div class="sep"></div>
  <a href="#">{icon('store')}View storefront{icon('ext',13,cls='x')}</a>
  <a href="#">{icon('gear')}Settings</a></nav>
 <div class="foot"><div class="avatar">PS</div><div>Pratima Shrestha<small>Owner</small></div></div>
</aside>
<main class="main">{content}</main>
<nav class="tabbar" aria-label="Sections">{tabs}</nav>
</div>'''
