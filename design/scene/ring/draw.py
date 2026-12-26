"""Фоны экрана с кольцом, нарисованные кодом: мелковые штрихи по зёрнам бумаги. Без генератора картинок.
python3 design/scene/ring/draw.py <куда> — телефон (941×1672) и компьютер (1672×941) + готовые webp в public/scene/ring с флагом --site"""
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
PICS = {'blue': night_lake, 'violet': violet, 'forest': forest}
def main():
    global W, H
    d = sys.argv[1]; os.makedirs(d, exist_ok=True)
    out = os.path.join(os.path.dirname(__file__), '../../../public/scene/ring')
    for tag, size in (('', (941, 1672)), ('-wide', (1672, 941))):
        W, H = size
        for name, f in PICS.items():
            f().save(f'{d}/{name}{tag}.png')
            if '--site' not in sys.argv: continue
            os.makedirs(out, exist_ok=True); im = Image.open(f'{d}/{name}{tag}.png')
            im.resize((828, 1471) if not tag else (1440, 810), Image.LANCZOS).save(f'{out}/{name}{tag}.webp', quality=Q, method=6)
            if not tag: im.resize((184, 327), Image.LANCZOS).save(f'{out}/{name}-mini.webp', quality=60, method=6)
Q = 52
if __name__ == '__main__': main()
