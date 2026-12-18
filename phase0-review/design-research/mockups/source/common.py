"""Shared tokens, icons and helpers for the Phase 0 mockups (sample data only)."""

FONT_LINK = ('<link rel="preconnect" href="https://fonts.googleapis.com">'
             '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>'
             '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:opsz,wght@14..32,400..700&display=swap">')

# Token values copied from section 10 of the architecture proposal.
TOKENS = """
:root{
  --bg:oklch(0.985 0.003 80); --surface:oklch(1 0 0); --surface-sunken:oklch(0.965 0.004 80);
  --border:oklch(0.90 0.005 80); --border-strong:oklch(0.82 0.006 80);
  --text-primary:oklch(0.22 0.010 250); --text-secondary:oklch(0.45 0.010 250); --text-muted:oklch(0.54 0.010 250);
  --accent:oklch(0.50 0.10 210); --accent-hover:oklch(0.45 0.10 210); --accent-subtle:oklch(0.95 0.025 210); --on-accent:oklch(0.99 0 0);
  --success:oklch(0.52 0.12 150); --success-subtle:oklch(0.95 0.035 150);
  --warning:oklch(0.55 0.13 70); --warning-subtle:oklch(0.95 0.045 80);
  --danger:oklch(0.53 0.17 27); --danger-subtle:oklch(0.95 0.03 27);
  --info:oklch(0.52 0.11 250); --info-subtle:oklch(0.95 0.025 250);
  --neutral-subtle:oklch(0.95 0.004 250);
  --shadow-pop:0 1px 2px rgba(24,28,36,0.06), 0 8px 24px rgba(24,28,36,0.10);
  --shadow-sheet:-1px 0 0 var(--border), -16px 0 40px rgba(24,28,36,0.08);
}
[data-theme="dark"]{
  --bg:oklch(0.17 0.006 250); --surface:oklch(0.21 0.006 250); --surface-sunken:oklch(0.15 0.006 250);
  --border:oklch(0.30 0.008 250); --border-strong:oklch(0.40 0.010 250);
  --text-primary:oklch(0.96 0.004 250); --text-secondary:oklch(0.75 0.008 250); --text-muted:oklch(0.62 0.008 250);
  --accent:oklch(0.72 0.11 210); --accent-hover:oklch(0.77 0.11 210); --accent-subtle:oklch(0.28 0.040 210); --on-accent:oklch(0.17 0.01 250);
  --success:oklch(0.74 0.14 150); --success-subtle:oklch(0.28 0.04 150);
  --warning:oklch(0.80 0.13 80); --warning-subtle:oklch(0.28 0.04 80);
  --danger:oklch(0.72 0.15 25); --danger-subtle:oklch(0.28 0.05 25);
  --info:oklch(0.74 0.11 250); --info-subtle:oklch(0.28 0.04 250);
  --neutral-subtle:oklch(0.26 0.006 250);
  --shadow-pop:0 0 0 1px var(--border), 0 8px 24px rgba(0,0,0,0.4);
  --shadow-sheet:-1px 0 0 var(--border), -16px 0 40px rgba(0,0,0,0.35);
}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{font-family:Inter,"Noto Sans Devanagari",system-ui,sans-serif;color:var(--text-primary);background:var(--bg);
  font-size:14px;line-height:20px;-webkit-font-smoothing:antialiased;font-feature-settings:"cv11","ss01"}
.num{font-variant-numeric:tabular-nums}
a{color:var(--accent);text-decoration:none}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.btn{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 12px;border-radius:8px;font:500 14px/20px Inter,sans-serif;
  border:1px solid var(--border-strong);background:var(--surface);color:var(--text-primary);white-space:nowrap}
.btn svg{width:16px;height:16px}
.btn-primary{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
.btn-quiet{border-color:transparent;background:transparent;color:var(--text-secondary)}
.badge{display:inline-block;vertical-align:middle;height:22px;padding:0 8px;border-radius:999px;font-size:12px;line-height:22px;font-weight:500;white-space:nowrap}
.badge::before{content:"";display:inline-block;vertical-align:1px;margin-right:5px;width:6px;height:6px;border-radius:50%;background:currentColor}
.b-success{background:var(--success-subtle);color:var(--success)}
.b-warning{background:var(--warning-subtle);color:var(--warning)}
.b-danger{background:var(--danger-subtle);color:var(--danger)}
.b-info{background:var(--info-subtle);color:var(--info)}
.b-neutral{background:var(--neutral-subtle);color:var(--text-secondary)}
.b-accent{background:var(--accent-subtle);color:var(--accent)}
.sample-flag{position:fixed;right:12px;bottom:10px;font-size:11px;line-height:16px;color:var(--text-muted);
  background:var(--surface);border:1px solid var(--border);border-radius:6px;padding:2px 8px}
"""

THEME_SCRIPT = ("<script>if(new URLSearchParams(location.search).get('theme')==='dark')"
                "document.documentElement.dataset.theme='dark'</script>")

_P = {
 'home':'<path d="M3 10.5 12 4l9 6.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
 'orders':'<path d="M6 3h12l1 18H5z"/><path d="M9 7a3 3 0 0 0 6 0"/>',
 'box':'<path d="m3 7 9-4 9 4v10l-9 4-9-4z"/><path d="m3 7 9 4 9-4M12 11v10"/>',
 'stack':'<path d="M4 6h16M4 12h16M4 18h10"/>',
 'users':'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.3-5.5 6.5-5.5s5.7 2 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.8.7 3 2.5 3.5 5.2"/>',
 'tag':'<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="8" cy="8" r="1.5"/>',
 'chart':'<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
 'gear':'<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9 7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/>',
 'search':'<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
 'plus':'<path d="M12 5v14M5 12h14"/>',
 'chev':'<path d="m6 9 6 6 6-6"/>',
 'right':'<path d="m9 6 6 6-6 6"/>',
 'ext':'<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
 'x':'<path d="M6 6l12 12M18 6 6 18"/>',
 'filter':'<path d="M3 5h18l-7 8v6l-4 2v-8z"/>',
 'download':'<path d="M12 4v11M7 10l5 5 5-5M4 20h16"/>',
 'print':'<path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M7 14h10v7H7z"/>',
 'truck':'<path d="M2 6h12v10H2zM14 9h4l4 4v3h-8"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
 'check':'<path d="m5 12 5 5 9-10"/>',
 'more':'<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
 'phone':'<path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 3 5a2 2 0 0 1 2-2"/>',
 'pin':'<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
 'cash':'<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 10v4M18 10v4"/>',
 'bank':'<path d="M3 9 12 4l9 5M5 10v7M9.5 10v7M14.5 10v7M19 10v7M3 20h18"/>',
 'bag':'<path d="M5 8h14l-1 13H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
 'menu':'<path d="M4 7h16M4 12h16M4 17h16"/>',
 'star':'<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-2.9-5.4 2.9 1.1-6L3.2 9.4l6.1-.8z"/>',
 'return':'<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
 'clock':'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 'heart':'<path d="M12 20s-8-4.7-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15.3 12 20 12 20z"/>',
 'cmd':'<path d="M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z"/>',
 'store':'<path d="M4 9 5.5 4h13L20 9M4 9v11h16V9M4 9h16M9 20v-6h6v6"/>',
}

def icon(name, size=16, sw=1.75, cls=''):
    return (f'<svg class="ic {cls}" width="{size}" height="{size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
            f'stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{_P[name]}</svg>')

def npr(n, prefix='Rs '):
    """Indian/Nepali digit grouping: 1,25,400."""
    neg = n < 0; n = abs(int(round(n)))
    s = str(n)
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        parts = []
        while len(head) > 2:
            parts.insert(0, head[-2:]); head = head[:-2]
        if head: parts.insert(0, head)
        s = ','.join(parts) + ',' + tail
    return ('-' if neg else '') + prefix + s

def page(title, css, body, page_w, page_h, theme=None, extra_head=''):
    th = f' data-theme="{theme}"' if theme else ''
    return (f'<!DOCTYPE html><html lang="en"{th}><head><meta charset="utf-8">'
            f'<meta name="viewport" content="width=device-width, initial-scale=1">'
            f'<title>{title}</title>{FONT_LINK}{THEME_SCRIPT}'
            f'<style>@page{{size:{page_w}px {page_h}px;margin:0}}{TOKENS}{css}</style>{extra_head}</head>'
            f'<body>{body}</body></html>')
