"""1:1 in-game views for the Willamette concept file (96 px = 1 m, one 1080p screen = 20 x 11.25 m).
Interiors come straight from the building data in wplans.py, ground from wterrain.py, so the views match the plans."""
import numpy as np, math
from PIL import Image, ImageDraw, ImageFilter, ImageEnhance
import wplans as P, wterrain as T
from town import t_wood, t_lino, t_concrete_floor, shade, fbm, rnd, hx, BAYER, M, PPM
from biome import LEAF

W, H = 1920, 1080
FL = dict(wood=t_wood, lino=t_lino, conc=t_concrete_floor, tile=lambda X, Y: t_lino(X, Y) * .9 + hx('#8f9a8c') * .1,
          carpet=lambda X, Y: shade('#6a5a5e', X, Y, 120, 30, .25, .2), vinyl=lambda X, Y: shade('#8a8478', X, Y, 121, 40, .2, .08),
          plank=lambda X, Y: t_wood(X, Y) * 0.85, dirt=lambda X, Y: shade('#5a4a38', X, Y, 122, 24, .4, .2))

def ground(zones, seed=3):
    """zones: [(material, x0, y0, x1, y1)] in metres, later wins; edges wobble and dither like the strips."""
    Y, X = np.mgrid[0:H, 0:W]; Xw, Yw = X + 40000, Y + 9000
    lay = np.zeros((H, W), int)
    for i, (name, x0, y0, x1, y1) in enumerate(zones):
        n = (fbm(Xw, Yw, 90, seed + i) - .5) * M(0.8) + (BAYER[Y % 4, X % 4] - .5) * 18 + (rnd(X // 3, Y // 3, seed + i) - .5) * 14
        m = (X > M(x0) + n) & (X < M(x1) - n) & (Y > M(y0) + n) & (Y < M(y1) - n)
        lay[m] = i
    out = np.zeros((H, W, 3))
    for i, (name, *_ ) in enumerate(zones):
        m = lay == i
        if m.any(): out[m] = T.MAT[name](Xw[m][None], Yw[m][None])[0]
    return out

class View:
    def __init__(s, base):
        s.a = base; s.im = None
    def paint_floor(s, fl, ox, oy):
        Y, X = np.mgrid[0:H, 0:W]
        for name, x, y, w, h, f in fl.rooms:
            x0, y0, x1, y1 = M(ox + x), M(oy + y), M(ox + x + w), M(oy + y + h)
            x0c, y0c, x1c, y1c = max(0, x0), max(0, y0), min(W, x1), min(H, y1)
            if x1c <= x0c or y1c <= y0c: continue
            Xs, Ys = X[y0c:y1c, x0c:x1c] + 5000, Y[y0c:y1c, x0c:x1c] + 5000
            s.a[y0c:y1c, x0c:x1c] = FL[f](Xs, Ys)
    def to_img(s):
        s.im = Image.fromarray(np.clip(s.a, 0, 255).astype(np.uint8)).convert('RGBA'); s.d = ImageDraw.Draw(s.im, 'RGBA')
    def shadow(s, box, r=0, off=(7, 9), al=70):
        x0, y0, x1, y1 = box; sh = Image.new('RGBA', s.im.size, (0, 0, 0, 0)); sd = ImageDraw.Draw(sh)
        sd.rounded_rectangle([x0 + off[0], y0 + off[1], x1 + off[0], y1 + off[1]], r, fill=(0, 0, 0, al)); s.im.alpha_composite(sh.filter(ImageFilter.GaussianBlur(4)))
    def walls(s, fl, ox, oy):
        d = s.d; t = M(0.18); col, top = (58, 54, 48, 255), (92, 86, 76, 255)
        for name, x, y, w, h, f in fl.rooms:
            x0, y0, x1, y1 = M(ox + x), M(oy + y), M(ox + x + w), M(oy + y + h)
            for r in ([x0 - t / 2, y0 - t / 2, x1 + t / 2, y0 + t / 2], [x0 - t / 2, y1 - t / 2, x1 + t / 2, y1 + t / 2], [x0 - t / 2, y0 - t / 2, x0 + t / 2, y1 + t / 2], [x1 - t / 2, y0 - t / 2, x1 + t / 2, y1 + t / 2]):
                d.rectangle(r, fill=col); d.rectangle([r[0], r[1], r[2], r[1] + 3], fill=top)
        for x, y, o, l, ext, broken in fl.doors:                 # cut openings, draw the leaf standing open
            X0, Y0 = M(ox + x), M(oy + y)
            if o == 'h':
                s.a_patch(X0, Y0 - t, X0 + M(l), Y0 + t); d.line([X0, Y0, X0 + (0 if l > 1.5 else 3), Y0 + M(min(l, .9))], fill=(110, 84, 58, 255), width=7)
            else:
                s.a_patch(X0 - t, Y0, X0 + t, Y0 + M(l)); d.line([X0, Y0, X0 + M(min(l, .9)), Y0 + 3], fill=(110, 84, 58, 255), width=7)
        for x, y, o, l, broken, boarded in fl.wins:
            X0, Y0 = M(ox + x), M(oy + y)
            c = (130, 100, 64, 255) if boarded else ((150, 170, 176, 150) if broken else (170, 196, 204, 230))
            if o == 'h': d.rectangle([X0, Y0 - 4, X0 + M(l), Y0 + 4], fill=c)
            else: d.rectangle([X0 - 4, Y0, X0 + 4, Y0 + M(l)], fill=c)
            if boarded:
                for k in range(3): d.line([X0 + (k * 30 if o == 'h' else -10), Y0 + (0 if o == 'h' else k * 30), X0 + (k * 30 + 40 if o == 'h' else 10), Y0 + (10 if o == 'h' else k * 30 + 40)], fill=(100, 76, 48, 255), width=8)
            if broken:
                rng = np.random.default_rng(int(X0 + Y0))
                for _ in range(60):
                    gx = X0 + (rng.uniform(0, M(l)) if o == 'h' else rng.normal(0, 40)); gy = Y0 + (rng.normal(0, 40) if o == 'h' else rng.uniform(0, M(l)))
                    d.polygon([(gx, gy), (gx + rng.uniform(2, 7), gy + rng.uniform(-3, 3)), (gx + rng.uniform(-2, 3), gy + rng.uniform(2, 6))], fill=(200, 220, 226, 200))
    def a_patch(s, x0, y0, x1, y1):
        x0, y0, x1, y1 = [int(v) for v in (x0, y0, x1, y1)]; x0, y0 = max(0, x0), max(0, y0); x1, y1 = min(W, x1), min(H, y1)
        if x1 > x0 and y1 > y0: s.im.paste(Image.fromarray(np.clip(s.floor_ref[y0:y1, x0:x1], 0, 255).astype(np.uint8)).convert('RGBA'), (x0, y0))
    def props(s, fl, ox, oy, rng):
        d = s.d
        for cat, x, y, w, h, lab, rnd_ in fl.props:
            b = [M(ox + x), M(oy + y), M(ox + x + w), M(oy + y + h)]
            if cat == 'D':
                s.decay(b, lab, rng); continue
            s.shadow(b, 4 if not rnd_ else 30, al=60 if cat != 'S' else 40)
            if rnd_: d.ellipse(b, fill=(92, 70, 48, 255), outline=(40, 30, 20, 255), width=2); continue
            s.draw_prop(b, cat, lab, rng)
        for x, y, w, h, lab in fl.holes:                         # light through the hole, water under it
            b = [M(ox + x), M(oy + y), M(ox + x + w), M(oy + y + h)]; s.decay(b, 'puddle', rng)
    def draw_prop(s, b, cat, lab, rng):
        d = s.d; x0, y0, x1, y1 = b; w, h = x1 - x0, y1 - y0
        wood, dark = (104, 80, 56, 255), (52, 40, 28, 255)
        if cat == 'S' and lab == '' and False:
            pass
        elif 'table' in lab or (lab == '' and cat != 'S'):
            d.rounded_rectangle(b, 3, fill=wood, outline=dark, width=2); d.line([x0 + 3, y0 + 3, x1 - 3, y0 + 3], fill=(140, 110, 80, 255), width=2)
        elif lab in ('cot', 'stretcher'):
            d.rectangle(b, fill=(84, 90, 70, 255), outline=(40, 44, 34, 255), width=2); d.rectangle([x0 + 6, y0 + 6, x1 - 6, y1 - 6], fill=(150, 146, 128, 255) if lab == 'cot' else (170, 150, 130, 255))
            if lab == 'stretcher':
                for _ in range(5): cx, cy = rng.uniform(x0 + 20, x1 - 20), rng.uniform(y0 + 10, y1 - 10); d.ellipse([cx - 9, cy - 6, cx + 9, cy + 6], fill=(110, 40, 34, 200))
        elif lab in ('counter', 'grill line', 'teller counter', 'bar', 'Rx counter', 'till'):
            d.rectangle(b, fill=(150, 146, 136, 255), outline=(60, 58, 54, 255), width=3); d.line([x0, y0 + 4, x1, y0 + 4], fill=(190, 186, 176, 255), width=3)
        elif lab in ('fridge', 'walk-in', 'boiler', 'panel', 'locked freezer'):
            d.rectangle(b, fill=(196, 194, 186, 255), outline=(80, 80, 76, 255), width=3); d.line([x0 + 6, y1 - 8, x1 - 6, y1 - 8], fill=(120, 120, 116, 255), width=3)
        elif lab == 'wood stove':
            d.rectangle(b, fill=(40, 40, 42, 255), outline=(20, 20, 20, 255), width=3); d.ellipse([x0 + w * .3, y0 + h * .3, x0 + w * .7, y0 + h * .7], fill=(70, 66, 62, 255))
        elif lab == 'piano':
            d.rectangle(b, fill=(30, 24, 20, 255), outline=(10, 8, 6, 255), width=3); d.rectangle([x0 + 4, y1 - 16, x1 - 4, y1 - 4], fill=(220, 214, 200, 255))
        elif lab in ('sofa',):
            d.rounded_rectangle(b, 10, fill=(96, 80, 70, 255), outline=(50, 40, 34, 255), width=3); d.rounded_rectangle([x0 + 10, y0 + 18, x1 - 10, y1 - 6], 6, fill=(116, 98, 86, 255))
        elif 'IV' in lab:
            d.ellipse([x0, y0, x0 + 26, y0 + 26], fill=(120, 120, 120, 255)); d.rectangle([x0 + 30, y0, x1, y1], fill=(220, 214, 200, 255), outline=(150, 40, 34, 255), width=2)
        elif lab == 'tourniquets':
            for _ in range(6): cx, cy = rng.uniform(x0, x1), rng.uniform(y0, y1); d.line([cx, cy, cx + rng.uniform(-24, 24), cy + rng.uniform(-24, 24)], fill=(30, 30, 30, 255), width=6)
        elif lab == 'skillet':
            d.ellipse([x0, y0, x0 + h, y1], fill=(30, 30, 30, 255)); d.line([x0 + h, (y0 + y1) / 2, x1, (y0 + y1) / 2], fill=(30, 30, 30, 255), width=6)
        elif 'calendar' in lab:
            d.rectangle([x0, y0, x1, y0 + 30], fill=(230, 226, 214, 255)); d.rectangle([x0, y0 + 40, x1, y1], fill=(60, 50, 40, 255))
        elif lab == 'coat hooks':
            d.rectangle([x0, y0, x1, y0 + 6], fill=dark)
            for i, c in enumerate(((120, 60, 40), (60, 70, 90), (180, 150, 60))): d.rounded_rectangle([x0 + 8 + i * 36, y0 + 4, x0 + 38 + i * 36, y1 + 10], 8, fill=(*c, 255))
        elif lab in ('bureau', 'dresser', 'wardrobe', 'filing', 'cabinet', 'desk', 'trunk', 'linen', 'footlocker'):
            d.rectangle(b, fill=(96, 72, 50, 255), outline=dark, width=3); d.line([x0 + 6, (y0 + y1) / 2, x1 - 6, (y0 + y1) / 2], fill=dark, width=2)
        elif 'box' in lab or 'canned' in lab or 'shelf' in lab or 'rack' in lab:
            d.rectangle(b, fill=(110, 104, 92, 255), outline=(50, 46, 40, 255), width=3)
            n = max(2, int(w / 30))
            for i in range(n): d.rectangle([x0 + 4 + i * (w - 8) / n, y0 + 4, x0 + 2 + (i + 1) * (w - 8) / n, y1 - 4], fill=(150, 130, 96, 255) if rng.random() > .3 else (90, 86, 80, 255))
        elif 'cash' in lab:
            d.rectangle(b, fill=(120, 124, 128, 255), outline=(50, 52, 54, 255), width=3)
            for _ in range(6): cx, cy = rng.uniform(x0 + 10, x1 - 30), rng.uniform(y0 + 10, y1 - 20); d.rectangle([cx, cy, cx + 26, cy + 12], fill=(120, 150, 110, 255), outline=(70, 90, 64, 255))
        elif 'torch' in lab:
            d.rectangle(b, fill=(120, 120, 124, 255), outline=(40, 40, 44, 255), width=4); d.line([x0 + w / 2, y0 + 10, x0 + w / 2, y1 - 10], fill=(220, 120, 40, 255), width=3)
        elif 'tanks' in lab:
            for i in range(2): d.ellipse([x0 + i * w / 2, y0, x0 + (i + 1) * w / 2, y0 + w / 2], fill=(60, 90, 60, 255) if i else (140, 40, 30, 255), outline=(20, 20, 20, 255), width=2)
        elif lab in ('flag',):
            d.rectangle(b, fill=(170, 40, 34, 255)); d.rectangle([x0, y0, x1, y0 + h * .3], fill=(220, 190, 60, 255))
        elif 'desk' in lab:
            d.rectangle(b, fill=(84, 90, 70, 255), outline=(30, 34, 24, 255), width=3); d.rectangle([x0 + 10, y0 + 10, x0 + 60, y0 + 50], fill=(220, 214, 196, 255))
        elif lab == 'sandbags':
            for r in range(2):
                for c in range(int(w / 40)): d.rounded_rectangle([x0 + c * 40 + (r % 2) * 20, y0 + r * h / 2, x0 + c * 40 + 38 + (r % 2) * 20, y0 + (r + 1) * h / 2 - 2], 10, fill=(150, 132, 96, 255), outline=(90, 78, 56, 255), width=2)
        elif cat == 'S' and lab == '':
            d.rounded_rectangle(b, 3, fill=(196, 186, 164, 255))
            for i in range(4):
                cx = x0 + w * (i % 2 * .6 + .2); cy = y0 + h * (i // 2 * .6 + .2)
                d.ellipse([cx - 13, cy - 13, cx + 13, cy + 13], fill=(232, 228, 216, 255), outline=(150, 146, 136, 255), width=2); d.ellipse([cx + 14, cy - 6, cx + 24, cy + 4], fill=(120, 150, 170, 255))
        elif lab in ('tub', 'toilet', 'sink'):
            d.rounded_rectangle(b, 14 if lab != 'tub' else 20, fill=(226, 224, 216, 255), outline=(140, 138, 130, 255), width=3)
            d.rounded_rectangle([x0 + 8, y0 + 8, x1 - 8, y1 - 8], 10, fill=(190, 196, 196, 255))
        elif lab == 'rug':
            d.rectangle(b, fill=(120, 54, 44, 255)); d.rectangle([x0 + 10, y0 + 10, x1 - 10, y1 - 10], outline=(200, 170, 110, 255), width=4)
        elif cat == 'S':
            d.rounded_rectangle(b, 4, fill=(110, 84, 60, 255))
            for _ in range(int(w * h / 900) + 3): cx, cy = rng.uniform(x0 + 6, x1 - 6), rng.uniform(y0 + 6, y1 - 6); c = [(200, 190, 170), (180, 60, 50), (60, 90, 150), (220, 180, 60)][rng.integers(0, 4)]; d.rectangle([cx - 6, cy - 4, cx + 6, cy + 4], fill=(*c, 255))
        else:
            d.rectangle(b, fill=wood, outline=dark, width=2)
    def stairs(s, fl, ox, oy):
        d = s.d
        for x, y, w, h, lab in fl.stairs:
            x0, y0, x1, y1 = M(ox + x), M(oy + y), M(ox + x + w), M(oy + y + h); d.rectangle([x0, y0, x1, y1], fill=(76, 62, 48, 255))
            n = int(max(w, h) / .26)
            for i in range(n):
                if h >= w: yy = y0 + (y1 - y0) * i / n; d.rectangle([x0, yy, x1, yy + 4], fill=(48, 38, 28, 255)); d.line([x0, yy + 5, x1, yy + 5], fill=(120, 96, 72, 255), width=2)
                else: xx = x0 + (x1 - x0) * i / n; d.rectangle([xx, y0, xx + 4, y1], fill=(48, 38, 28, 255))
            g = Image.new('RGBA', s.im.size, (0, 0, 0, 0)); gd = ImageDraw.Draw(g)       # going down: darker toward the bottom
            if 'DOWN' in lab or 'CELLAR' in lab: gd.rectangle([x0, y0, x1, y1], fill=(0, 0, 0, 110)); s.im.alpha_composite(g)
    def clutter(s, fl, ox, oy, rng, n=6):
        d = s.d
        for name, x, y, w, h, f in fl.rooms:
            if w * h < 6: continue
            for _ in range(int(n * w * h / 30)):
                cx, cy = M(ox + x + rng.uniform(.3, w - .3)), M(oy + y + rng.uniform(.3, h - .3)); k = rng.integers(0, 5)
                if k == 0: d.polygon([(cx, cy), (cx + 22, cy + 4), (cx + 18, cy + 30), (cx - 4, cy + 26)], fill=(226, 222, 206, 230))   # paper
                elif k == 1: c = LEAF[rng.integers(0, 5)]; d.ellipse([cx - 6, cy - 4, cx + 6, cy + 4], fill=(*c, 255))
                elif k == 2: d.ellipse([cx - 22, cy - 14, cx + 22, cy + 14], fill=(60, 50, 40, 22))                                  # dust and dirt
                elif k == 3 and f not in ('dirt', 'conc'): d.rounded_rectangle([cx, cy, cx + 26, cy + 12], 5, fill=(70, 50, 36, 255))   # a shoe, a book
    def decay(s, b, lab, rng):
        x0, y0, x1, y1 = b; ov = Image.new('RGBA', s.im.size, (0, 0, 0, 0)); od = ImageDraw.Draw(ov)
        if 'moss' in lab or 'mould' in lab:
            for _ in range(int((x1 - x0) * (y1 - y0) / 120)):
                cx, cy = rng.uniform(x0, x1), rng.uniform(y0, y1); r = rng.uniform(3, 10); od.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(70, 96, 50, 120) if 'moss' in lab else (40, 50, 40, 110))
        elif 'water' in lab or 'puddle' in lab or 'leak' in lab:
            for _ in range(14):
                cx, cy = rng.uniform(x0, x1), rng.uniform(y0, y1); rx, ry = rng.uniform(30, 90), rng.uniform(20, 50); od.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=(40, 56, 62, 70))
        elif 'drag' in lab:
            od.line([x0, (y0 + y1) / 2, x1, (y0 + y1) / 2 + 10], fill=(70, 30, 24, 90), width=int(y1 - y0) // 2)
        else:
            for _ in range(40): cx, cy = rng.uniform(x0, x1), rng.uniform(y0, y1); od.ellipse([cx - 4, cy - 4, cx + 4, cy + 4], fill=(200, 200, 190, 90))
        s.im.alpha_composite(ov.filter(ImageFilter.GaussianBlur(3)))
    def sprite(s, path, x, y, ang):
        sp = Image.open(path).convert('RGBA').rotate(-ang, resample=Image.NEAREST, expand=False)
        sh = Image.new('RGBA', sp.size, (0, 0, 0, 0)); sh.putalpha(sp.getchannel('A').point(lambda v: 70 if v else 0))
        s.im.alpha_composite(sh.filter(ImageFilter.GaussianBlur(3)), (int(M(x) - 80 + 6), int(M(y) - 80 + 8))); s.im.alpha_composite(sp, (int(M(x) - 80), int(M(y) - 80)))
    def grade(s, kind):
        im = s.im.convert('RGB')
        if kind == 'overcast': im = ImageEnhance.Color(im).enhance(.82); im = ImageEnhance.Brightness(im).enhance(.95)
        a = np.asarray(im).astype(float)
        if kind == 'night':
            a = a * 0.16 + np.array([4, 6, 10])
        Y, X = np.mgrid[0:H, 0:W]; v = 1 - 0.28 * (((X - W / 2) / (W / 2)) ** 2 + ((Y - H / 2) / (H / 2)) ** 2); a *= v[..., None]
        return a
    def light_pool(s, a, x, y, ang, rng_m=9, half=24, warm=(255, 236, 200)):
        """Flashlight cone added onto a darkened frame (same falloff as the game's light map)."""
        Y, X = np.mgrid[0:H, 0:W]; dx, dy = X - M(x), Y - M(y); dist = np.hypot(dx, dy) / PPM
        th = np.degrees(np.arctan2(dy, dx)) - ang; th = (th + 180) % 360 - 180
        cone = np.clip(1 - np.abs(th) / half, 0, 1) ** .7 * np.clip(1 - dist / rng_m, 0, 1) ** 1.4 + np.clip(1 - dist / 1.4, 0, 1) * .35
        return a, np.clip(cone * 1.25, 0, 1)

def interior(bid, fi, ox, oy, zones, actors, grade='overcast', name='view', light=None, extra=None, solid=False):
    b = P.BY[bid]; fl = b.floors[fi]
    base = ground(zones)
    if solid: base = base * 0 + np.array([22, 21, 20])
    v = View(base.copy()); v.paint_floor(fl, ox, oy); v.floor_ref = v.a.copy(); v.to_img()
    rng = np.random.default_rng(5); v.clutter(fl, ox, oy, rng); v.stairs(fl, ox, oy); v.walls(fl, ox, oy); v.props(fl, ox, oy, rng)
    if extra: extra(v)
    for path, x, y, ang in actors: v.sprite(path, x, y, ang)
    if light:
        bright = np.asarray(v.im.convert('RGB')).astype(float); a = v.grade('night'); _, cone = v.light_pool(a, *light)
        a = a * (1 - cone[..., None]) + bright * cone[..., None] * np.array([1.0, .96, .88])
    else: a = v.grade(grade)
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(f'out/willamette/view_{name}.png', optimize=True); print(name)

OP = '/home/claude/ironline/public/assets/img/op_hx4.png'; CO = '/home/claude/ironline/public/assets/img/coalition.png'
if __name__ == '__main__':
    # 1) Dahl farmhouse, ground floor: the kitchen and the aid station, roof faded because you're inside
    def yard(v):
        d = v.d
        d.line([M(17.2), M(1.0), M(19.8), M(1.6)], fill=(200, 196, 186, 255), width=3)               # clothesline
        for i in range(3): d.rectangle([M(17.4 + i * .8), M(1.1 + i * .2), M(18.0 + i * .8), M(1.9 + i * .2)], fill=(168, 166, 156, 230))
        d.ellipse([M(4.2), M(2.4), M(4.5), M(2.7)], fill=(150, 60, 40, 255))                          # dog bowl on the porch
    interior('dahl', 0, 2.0, -0.8, [('pasture', -5, -5, 25, 15), ('gravel', 15.5, -5, 25, 15), ('mud', 16.2, 8, 25, 15), ('leaf', -5, 9.8, 6, 15)],
             [(OP, 9.2, 6.6, 200), ], 'overcast', 'dahl_kitchen', extra=yard)
    # 2) The bank vault basement at night: your weapon light is the only light
    interior('bank', 1, 1.0, -6.4, [('gravel', -5, -5, 25, 15)], [(OP, 13.4, 5.4, 182)], name='bank_vault', light=(13.2, 5.4, 182, 12, 24), solid=True)

def bridge_view():
    """Hollis covered bridge from the east bank: road, verge, riverbank bands, shallows, deep water; you're inside, so its roof is faded."""
    zones = [('pasture', -5, -5, 25, 15), ('cured', 13.4, -5, 25, 15), ('bramble', 9.5, -5, 13.6, 4.6), ('bramble', 9.5, 7.4, 13.6, 15), ('mud', 7.6, -5, 9.9, 15),
             ('cobble', 5.4, -5, 8.0, 15), ('shallow', 2.6, -5, 5.6, 15), ('deep', -5, -5, 2.8, 15), ('cobble', 4.4, 9.5, 7.2, 13), ('gravel', 12, 4.6, 25, 7.4), ('asphalt', 13.2, 5.0, 25, 7.0)]
    v = View(ground(zones, seed=11)); v.to_img(); d = v.d
    x0, x1, y0, y1 = M(-1), M(12.2), M(4.4), M(7.6)                    # the bridge deck, 3.2 m wide, timber planks across
    v.shadow([x0, y0 - 20, x1, y1 + 20], 0, (10, 14), 90)
    d.rectangle([x0, y0, x1, y1], fill=(96, 74, 52, 255))
    for xx in range(x0, x1, 24): d.line([xx, y0, xx, y1], fill=(64, 48, 34, 255), width=3)
    d.line([x0, (y0 + y1) / 2 - 40, x1, (y0 + y1) / 2 - 40], fill=(120, 96, 70, 255), width=26); d.line([x0, (y0 + y1) / 2 + 40, x1, (y0 + y1) / 2 + 40], fill=(120, 96, 70, 255), width=26)   # wheel runners
    for yy in (y0 - 12, y1 + 12): d.rectangle([x0, yy - 12, x1, yy + 12], fill=(122, 50, 38, 255), outline=(60, 24, 18, 255), width=3)   # red board walls
    for xx in range(x0 + 40, x1, M(2.4)):
        for yy in (y0 - 12, y1 + 12): d.rectangle([xx - 10, yy - 16, xx + 10, yy + 16], fill=(80, 60, 44, 255))   # truss posts
        d.rectangle([xx - 140, y0 - 24, xx - 110, y0 - 2], fill=(150, 170, 176, 160)) if xx < M(6) else None        # window slots over the water
    ov = Image.new('RGBA', v.im.size, (0, 0, 0, 0)); od = ImageDraw.Draw(ov); od.rectangle([x0, y0 - 26, x1, y1 + 26], outline=(232, 119, 46, 140), width=3); v.im.alpha_composite(ov)  # faded-roof outline
    rng = np.random.default_rng(3)
    for _ in range(70): c = LEAF[rng.integers(0, 5)]; cx, cy = rng.uniform(x0, x1), rng.uniform(y0, y1); d.ellipse([cx - 6, cy - 4, cx + 6, cy + 4], fill=(*c, 255))
    for _ in range(12): cx, cy = rng.uniform(M(13), M(19)), rng.uniform(M(4.8), M(7.2)); d.ellipse([cx - 4, cy - 4, cx + 4, cy + 4], fill=(170, 140, 60, 255))  # brass on the road
    v.sprite(OP, 9.4, 6.4, 180); v.sprite(CO, 16.6, 2.6, 200)
    for i, (x, y) in enumerate(((17.5, 9.2), (18.6, 9.8))):
        d.ellipse([M(x) - 9, M(y) - 5, M(x) + 9, M(y) + 5], fill=(30, 30, 34, 255)); d.polygon([(M(x) - 8, M(y)), (M(x) - 20, M(y) - 8), (M(x) - 6, M(y) - 3)], fill=(40, 40, 44, 255))  # crows on the verge
    a = v.grade('overcast'); Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save('out/willamette/view_bridge.png', optimize=True); print('bridge')

if __name__ == '__main__': bridge_view()
