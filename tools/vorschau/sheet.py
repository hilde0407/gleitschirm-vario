# SVG-Vorschauen zu einem Übersichtsbild zusammensetzen: python3 sheet.py <Ordner> <Ziel.png> [Spalten] [Namen,kommagetrennt]
import sys, json, os
from playwright.sync_api import sync_playwright
d, out = sys.argv[1], sys.argv[2]; cols = int(sys.argv[3]) if len(sys.argv) > 3 else 4
j = json.load(open(os.path.join(d, 'shots.json'))); names = sys.argv[4].split(',') if len(sys.argv) > 4 else j['shots']
W, H = j['dev']['width'], j['dev']['height']
cells = ''.join('<figure style="margin:0;text-align:center"><div>%s</div><figcaption style="color:#9aa;font:13px sans-serif;margin-top:4px">%s</figcaption></figure>' % (open(os.path.join(d, n + '.svg')).read().replace('id="scr"', 'id="scr%d"' % i).replace('url(#scr)', 'url(#scr%d)' % i).replace('id="c', 'id="k%dc' % i).replace('url(#c', 'url(#k%dc' % i), n) for i, n in enumerate(names))
html = '<body style="margin:0;background:#12161c;padding:16px;display:grid;grid-template-columns:repeat(%d,%dpx);gap:18px;width:max-content">%s</body>' % (cols, W, cells)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': cols * (W + 18) + 32, 'height': 800}); pg.set_content(html); pg.screenshot(path=out, full_page=True); b.close()
print(out)
