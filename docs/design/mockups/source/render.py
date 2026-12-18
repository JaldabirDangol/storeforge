"""Render HTML files in a real Chromium engine (Qt WebEngine) and save PNG screenshots.
usage: render.py out.png file.html width [height|full] [dark]"""
import sys, os
os.environ.setdefault('QT_QPA_PLATFORM', 'offscreen')
px = os.environ.get('HTTPS_PROXY') or os.environ.get('https_proxy')
flags = '--disable-gpu --no-sandbox --force-device-scale-factor=1'
if px: flags += f' --proxy-server={px}'
os.environ['QTWEBENGINE_CHROMIUM_FLAGS'] = flags
from PyQt6.QtCore import QUrl, QTimer, QSize
from PyQt6.QtWidgets import QApplication
from PyQt6.QtWebEngineWidgets import QWebEngineView
from PyQt6.QtWebEngineCore import QWebEngineSettings
jobs = []  # (out, file, w, h, dark)
args = sys.argv[1:]
for a in args:
    out, f, w, h, *rest = a.split('|')
    jobs.append((out, f, int(w), h, bool(rest and rest[0] == 'dark')))
app = QApplication(['render'])
v = QWebEngineView()
s = v.settings()
s.setAttribute(QWebEngineSettings.WebAttribute.LocalContentCanAccessRemoteUrls, True)
s.setAttribute(QWebEngineSettings.WebAttribute.ShowScrollBars, False)
state = {'i': -1}
def nxt():
    state['i'] += 1
    if state['i'] >= len(jobs): app.quit(); return
    out, f, w, h, dark = jobs[state['i']]
    v.resize(w, 900 if h == 'full' else int(h))
    url = QUrl.fromLocalFile(os.path.abspath(f))
    if dark: url.setQuery('theme=dark')
    v.load(url)
def loaded(ok):
    out, f, w, h, dark = jobs[state['i']]
    def measure():
        if h == 'full':
            v.page().runJavaScript('Math.ceil(document.documentElement.scrollHeight)', lambda ht: (v.resize(w, int(ht)), QTimer.singleShot(700, shoot)))
        else:
            shoot()
    def shoot():
        v.page().runJavaScript('JSON.stringify({sw:document.documentElement.scrollWidth, cw:document.documentElement.clientWidth, fonts:[...document.fonts].filter(f=>f.status=="loaded").map(f=>f.family+" "+f.weight).slice(0,4)})',
            lambda r: (print(out, r, flush=True), v.grab().save(out), nxt()))
    QTimer.singleShot(1500, measure)
v.loadFinished.connect(loaded)
v.show()
QTimer.singleShot(0, nxt)
app.exec()
