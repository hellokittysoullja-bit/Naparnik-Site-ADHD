"""Фоны экрана с кольцом, нарисованные кодом: мелковые штрихи по зёрнам бумаги. Без генератора картинок.
python3 design/scene/ring/draw.py <куда> — телефон (941×1672) и компьютер (1672×941) + готовые webp в public/scene/ring с флагом --site;
после --site можно назвать рисунки: … --site newyear"""
import sys, math, os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
W, H = 941, 1672
# рисунок задан для телефона; на широком левые предметы держатся левого края, правые — правого, высоты — в долях
X = lambda x: x if x < 470 else W - (941 - x)
Y = lambda y: y * H / 1672
K = lambda v: v * (1 if H > W else .8)
def hexc(h): return np.array([int(h[i:i+2], 16) for i in (1, 3, 5)], float)
def noise(r, s):
    a = Image.fromarray((r.random((H // s + 2, W // s + 2)) * 255).astype('uint8')).resize((W, H), Image.BICUBIC)
    return np.asarray(a).astype(float) / 255
class Pic:
    def __init__(s, seed):
        s.r = np.random.default_rng(seed); s.a = np.zeros((H, W, 3))
        n = .55 * s.r.random((H, W)) + .3 * noise(s.r, 3) + .15 * noise(s.r, 9)
        s.grain = (n - n.min()) / (n.max() - n.min())
    def lay(s, mask, col, k=1.0, bite=.0):
        """мелок ложится на выступы бумаги: где зерно ниже bite, просвечивает нижний слой"""
        m = mask * np.clip((s.grain - bite) * 7, 0, 1) * k
        s.a = s.a * (1 - m[..., None]) + hexc(col) * m[..., None]
    def strokes(s, mask, col, n, ang, ln=(50, 170), w=(3, 7), k=.5, bite=.42):
        im = Image.new('L', (W, H)); d = ImageDraw.Draw(im)
        for _ in range(n):
            x, y = s.r.uniform(-60, W), s.r.uniform(-20, H + 20); L = s.r.uniform(*ln); a = math.radians(ang + s.r.normal(0, 6)); c = s.r.normal(0, 5)
            p = [(x + math.cos(a) * L * t - math.sin(a) * c * math.sin(math.pi * t), y + math.sin(a) * L * t + math.cos(a) * c * math.sin(math.pi * t)) for t in np.linspace(0, 1, 7)]
            d.line(p, fill=int(s.r.uniform(110, 255)), width=int(s.r.uniform(*w)))
        s.lay(mask * np.asarray(im).astype(float) / 255, col, k, bite)
    def line(s, pts, col, w=6, k=.9):
        im = Image.new('L', (W, H)); d = ImageDraw.Draw(im)
        for o in (0, 2.2):
            q = [(x + s.r.normal(0, 1.4) + o, y + s.r.normal(0, 1.4)) for x, y in pts]
            d.line(q, fill=255, width=w, joint='curve')
        s.lay(np.asarray(im.filter(ImageFilter.GaussianBlur(1))).astype(float) / 255, col, k, .34)
    def poly(s, pts):
        im = Image.new('L', (W, H)); ImageDraw.Draw(im).polygon(pts, fill=255)
        return np.asarray(im.filter(ImageFilter.GaussianBlur(1.6))).astype(float) / 255
    def shape(s, pts, base, light, dark, n, ang, close=True):
        m = s.poly(pts); s.lay(m, base); s.strokes(m, light, n, ang); s.strokes(m, dark, n // 2, ang + 4, k=.4)
        s.line(pts + ([pts[0]] if close else []), dark, 6); return m
    def sky(s, stops, light, dark):
        y = np.linspace(0, 1, H)[:, None] + (noise(s.r, 60) - .5) * .09
        xs = [t for t, _ in stops]; cs = np.array([hexc(c) for _, c in stops])
        s.a = np.stack([np.interp(y, xs, cs[:, i]) for i in range(3)], -1)
        one = np.ones((H, W)); s.strokes(one, light, 1500, -24, (70, 230), k=.2); s.strokes(one, dark, 1200, -20, (70, 230), k=.32)
    def ridge(s, y, amp, seed, base, light, dark, n=700):
        y = Y(y); n = n if H > W else int(n * 1.3)
        q = np.random.default_rng(seed); ph = q.uniform(0, 6.3, 3)
        top = [(x, y + amp * (math.sin(x / 170 + ph[0]) * .6 + math.sin(x / 71 + ph[1]) * .25 + math.sin(x / 330 + ph[2]))) for x in range(-20, W + 40, 16)]
        m = s.poly(top + [(W + 40, H + 20), (-20, H + 20)]); s.lay(m, base); s.strokes(m, light, n, -16, k=.42); s.strokes(m, dark, n, -12, k=.4); s.line(top, dark, 6)
        return lambda x: float(np.interp(x, [p[0] for p in top], [p[1] for p in top]))
    def disc(s, x, y, r, base, light, dark):
        x, y, r = X(x), Y(y), K(r); pts = [(x + (r + s.r.normal(0, 1.6)) * math.cos(t), y + (r + s.r.normal(0, 1.6)) * math.sin(t)) for t in np.linspace(0, 6.283, 60)]
        s.shape(pts, base, light, dark, 1500, -35)
    def star(s, x, y, r, col):
        x, y = X(x), Y(y); a0 = s.r.uniform(-.3, .3); pts = [(x + (r if i % 2 == 0 else r * .46) * math.sin(a0 + i * math.pi / 5), y - (r if i % 2 == 0 else r * .46) * math.cos(a0 + i * math.pi / 5)) for i in range(10)]
        s.lay(s.poly(pts), col, 1, .2)
    def fir(s, x, y, h, base, light, dark):
        w = h * .3; pts = [(x, y - h)]
        side = []
        for i, t in enumerate((.36, .68, 1.0)): side += [(w * t, -h + h * t * .92), (w * t * .55, -h + h * t * .86)] if t < 1 else [(w, -h * .06)]
        pts += [(x + a, y + b) for a, b in side] + [(x - a, y + b) for a, b in side[::-1]]
        s.shape(pts, base, light, dark, 900, -60)
    def save(s, f): Image.fromarray(np.clip(s.a, 0, 255).astype('uint8')).save(f)
def night_lake():
    p = Pic(3); p.sky([(0, '#1b2466'), (.45, '#27408f'), (.7, '#2f6f9f'), (1, '#2f6f9f')], '#6f8fe0', '#141a4e')
    p.disc(766, 330, 70, '#ffe6a6', '#fff5d2', '#e0b765')
    for x, y, r in ((95, 260, 17), (395, 70, 12), (560, 100, 14), (880, 560, 15), (60, 620, 13), (215, 640, 10)): p.star(x, y, r, '#ffe6a6')
    p.ridge(1190, 34, 4, '#234f7d', '#3f77a6', '#16335c'); g = p.ridge(1290, 26, 9, '#1c3f5f', '#33678a', '#102744')
    for x, h in ((70, 260), (185, 180), (800, 200), (895, 290)): p.fir(X(x), g(X(x)) + 25, K(h), '#17414f', '#2f7480', '#0d2532')
    p.ridge(1420, 16, 2, '#17324e', '#2a5676', '#0e2036'); return p
def violet():
    p = Pic(5); p.sky([(0, '#33205f'), (.4, '#5a3186'), (.66, '#a04a86'), (.8, '#d9776f'), (1, '#d9776f')], '#b98be6', '#27164c')
    p.disc(162, 330, 62, '#ffdcae', '#fff0d6', '#d99a72')
    for x, y, r in ((860, 250, 16), (585, 75, 11), (410, 100, 13), (890, 600, 13), (50, 560, 12)): p.star(x, y, r, '#ffdcae')
    p.ridge(1210, 40, 7, '#6b3a78', '#8f559a', '#40204f'); p.ridge(1320, 30, 12, '#4d2b66', '#6e4489', '#2b163f'); p.ridge(1440, 20, 3, '#38204f', '#543472', '#1f1030'); return p
def forest():
    p = Pic(8); p.sky([(0, '#123f45'), (.5, '#1c5f5a'), (.8, '#3d8a6c'), (1, '#3d8a6c')], '#69b596', '#0c2c33')
    p.disc(772, 300, 60, '#f6efb4', '#fffbdc', '#c9c07a')
    for x, y, r in ((110, 230, 14), (400, 100, 11), (570, 70, 12), (880, 540, 12)): p.star(x, y, r, '#f6efb4')
    g = p.ridge(1230, 22, 6, '#1d5a50', '#357d6b', '#0e3533')
    for x, h in ((40, 420), (150, 330), (250, 230), (720, 230), (815, 350), (915, 450)): p.fir(X(x), g(X(x)) + 40, K(h), '#17483f', '#2f7562', '#0b2a28')
    p.ridge(1380, 18, 10, '#174239', '#2b6654', '#0a2623'); return p
NY = ['#ffcf5a', '#ff6b57', '#7cc8ff', '#b6f04a', '#ff9ec7']
def ball(p, x, y, r, c, edge=None, glow=True):
    ring = lambda q, dx=0: [(x + dx + q * math.cos(t), y + dx + q * math.sin(t)) for t in np.linspace(0, 6.283, 24)]
    if glow:
        yy, xx = np.mgrid[0:H, 0:W]; p.lay(np.exp(-((xx - x) ** 2 + (yy - y) ** 2) / (2 * (r * 2.3) ** 2)), c, .42)
    if edge: p.lay(p.poly(ring(r + 3.5)), edge, 1, .1)
    p.lay(p.poly(ring(r)), c, 1, .05); p.lay(p.poly(ring(r * .3, -r * .35)), '#ffffff', .75)
def garland(p, x0, x1, y, sag, n, o, r, cord, edge=None, glow=True):
    at = lambda t: (x0 + (x1 - x0) * t, y + sag * 4 * t * (1 - t)); p.line([at(t) for t in np.linspace(0, 1, 40)], cord, 5)
    for i in range(n):
        x, v = at((i + .5) / n); p.line([(x, v), (x, v + r)], cord, 6); ball(p, x, v + r * 2, r, NY[(i + o) % 5], edge, glow)
def snowy_fir(p, x, y, h):
    cap = lambda pts: (p.lay(p.poly(pts), '#e9f1ff', 1, .08), p.strokes(p.poly(pts), '#a9c0ea', 240, -20, (20, 60), k=.45))
    w = h * .3; p.fir(x, y, h, '#1c5a50', '#38857a', '#0d2e36')
    cap([(x, y - h - 2), (x + w * .2, y - h * .8), (x + w * .06, y - h * .835), (x - w * .04, y - h * .8), (x - w * .2, y - h * .8)])
    for t in (.36, .68, 1.0):
        b = y - h + h * t * .92 if t < 1 else y - h * .06; v = w * t
        for s in (-1, 1): cap([(x + s * v * 1.02, b + 4), (x + s * v * .62, b - h * .085), (x + s * v * .36, b - h * .085), (x + s * v * .55, b - h * .02)])
def new_year():
    """Новогодняя ночь (владелец 28.12): гирлянда сверху, наряженные ёлки, домик, подарки. Снег идёт кодом (Air)"""
    p = Pic(21); p.sky([(0, '#17205e'), (.4, '#27408f'), (.62, '#3a55a8'), (.76, '#8a90d6'), (1, '#8a90d6')], '#86a2ea', '#141a4e')
    p.disc(785, 400, 46, '#ffe6a6', '#fff5d2', '#e0b765')
    for x, y, r in ((150, 470, 13), (300, 330, 10), (590, 300, 11), (815, 640, 12), (130, 690, 11), (470, 380, 8)): p.star(x, y, r, '#ffe6a6')
    p.ridge(1215, 30, 4, '#7f93d2', '#b3c2ee', '#4c5fa6'); g = p.ridge(1290, 20, 9, '#b4c5ee', '#e3ecff', '#7389c6')
    x = X(395); y = g(x) + 12; k = K(1); q = lambda *a: [(x + dx * k, y + dy * k) for dx, dy in a]
    p.shape(q((-52, 0), (-52, -58), (52, -58), (52, 0)), '#7a4a3c', '#a56a52', '#3f2430', 300, -10)
    p.shape(q((-72, -52), (0, -118), (72, -52)), '#e9f1ff', '#ffffff', '#7389c6', 200, -30); p.lay(p.poly(q((-22, -42), (16, -42), (16, -10), (-22, -10))), NY[0], 1, .05)
    for x, h in ((560, 120), (625, 165)): snowy_fir(p, X(x), g(X(x)) + 18, K(h))
    p.ridge(1415, 12, 2, '#d5e0fb', '#f7faff', '#8ea2d8')
    for x, y, h in ((752, 1478, 430), (190, 1470, 330)):
        x, y, h = X(x), Y(y), K(h); snowy_fir(p, x, y, h)
        for i, (dx, t) in enumerate(((0, .25), (-.12, .34), (.17, .4), (-.3, .52), (.02, .55), (.36, .6), (-.48, .75), (-.12, .74), (.25, .79), (.62, .86), (-.7, .9), (0, .9), (.42, .93))): ball(p, x + dx * h * .3, y - h + h * t * .95, h * .021, NY[i % 5])
        r = h * .062; a = [(x + (r if i % 2 == 0 else r * .46) * math.sin(i * math.pi / 5), y - h - 8 - (r if i % 2 == 0 else r * .46) * math.cos(i * math.pi / 5)) for i in range(10)]; p.lay(p.poly(a), NY[0], 1, .1)
    for x, y, w, h, c, l, d in ((590, 1490, 66, 52, '#c8433c', '#ef7a66', '#6e1f2a'), (292, 1486, 58, 46, '#2e8f6f', '#58c39b', '#124a3c')):
        x, y, w, h = X(x), Y(y), K(w), K(h); p.shape([(x, y), (x, y - h), (x + w, y - h), (x + w, y)], c, l, d, 200, -20)
        p.lay(p.poly([(x + w * .42, y), (x + w * .42, y - h), (x + w * .58, y - h), (x + w * .58, y)]), NY[0], 1, .05)
        for s in (-1, 1): p.lay(p.poly([(x + w / 2, y - h), (x + w / 2 + s * w * .3, y - h * 1.42), (x + w / 2 + s * w * .38, y - h * 1.05)]), NY[0], 1, .05)
    p.ridge(1525, 8, 6, '#2f4590', '#4f69b8', '#1b2a66')
    # телефон: 97 из 1672 — между кнопками и надписью; на широком рисунок не выше экрана, место то же в пикселях экрана
    n = 2 if H > W else 4; a = 60 if H > W else 0; step = (W - 2 * a) / n
    for i in range(n): garland(p, a + step * i, a + step * (i + 1), 97 if H > W else 38, 14, 6 if H > W else 9, i, 10 if H > W else 8, '#10183f')
    return p
def snow_garland(f):
    """Гирлянда для дневного «Снежного утра»: прозрачная плитка на одну петлю (196×64 px экрана ×3), повторяется по ширине"""
    global W, H
    W, H = 588, 192; two = []
    for base in (0, 255):
        p = Pic(4); p.a[:] = base; garland(p, 0, W, 14, 72, 6, 0, 20, '#4a2f2a', '#4a2f2a', False); two.append(p.a)
    al = np.clip(1 - (two[1] - two[0]).mean(-1) / 255, 0, 1); rgb = two[0] / np.maximum(al, .02)[..., None]
    Image.fromarray(np.dstack([np.clip(rgb, 0, 255), al * 255]).astype('uint8'), 'RGBA').save(f, quality=70, method=6)
PICS = {'blue': night_lake, 'violet': violet, 'forest': forest, 'newyear': new_year}
def main():
    global W, H
    d = sys.argv[1]; os.makedirs(d, exist_ok=True)
    out = os.path.join(os.path.dirname(__file__), '../../../public/scene/ring')
    for tag, size in (('', (941, 1672)), ('-wide', (1672, 941))):
        W, H = size
        for name, f in PICS.items():
            if len(sys.argv) > 3 and name not in sys.argv: continue
            f().save(f'{d}/{name}{tag}.png')
            if '--site' not in sys.argv: continue
            os.makedirs(out, exist_ok=True); im = Image.open(f'{d}/{name}{tag}.png')
            im.resize((828, 1471) if not tag else (1440, 810), Image.LANCZOS).save(f'{out}/{name}{tag}.webp', quality=Q, method=6)
            if not tag: im.resize((184, 327), Image.LANCZOS).save(f'{out}/{name}-mini.webp', quality=60, method=6)
    if '--site' in sys.argv: snow_garland(os.path.join(out, '../day/garland.webp'))
Q = 52
if __name__ == '__main__': main()
