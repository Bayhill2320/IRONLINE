"""Willamette ground materials at 96 px = 1 m, and how they blend.
Every material is a function of world pixel coords, so it tiles forever with no seams. Neighbouring materials meet
along a noisy edge and are mixed with an ordered dither, so a road verge or a riverbank never has a straight seam.
The same rules become the in-game terrain renderer in 0.5. Output: concept-art studies for the Willamette Design file."""
import os, numpy as np
from PIL import Image, ImageDraw
from town import fbm, vnoise, rnd, shade, specks, hx, BAYER, t_asphalt, t_gravel, t_concrete, M, PPM
from biome import LEAF

OUT = 'out/willamette'; os.makedirs(OUT, exist_ok=True)

# ------------------------------------------------------------------------------------------------ materials
def m_pasture(X, Y):
    g = shade('#56633c', X, Y, 6, 26, 0.5, 0.12)
    t = np.clip((fbm(X, Y, 140, 7) - 0.62) * 3, 0, 1)[..., None] * 0.5
    g = g * (1 - t) + shade('#8c7f48', X, Y, 8, 26, 0.4, 0.1) * t
    r = rnd(X, Y // 3, 61); g[r > 0.88] *= 1.22; g[r < 0.1] *= 0.72
    return g

def m_cured(X, Y):
    g = shade('#a08a4a', X, Y, 11, 22, 0.45, 0.12)
    r = rnd(X, Y // 4, 62); g[r > 0.85] *= 1.18; g[r < 0.16] *= 0.7           # long dry blades
    gr = fbm(X, Y, 50, 12) > 0.7; g[gr] = g[gr] * 0.6 + hx('#6b7040') * 0.4      # green underneath
    return g

def m_lawn(X, Y):
    g = m_pasture(X, Y) * 1.03
    bare = fbm(X, Y, 60, 13) > 0.7; g[bare] = g[bare] * 0.35 + shade('#6a5a44', X, Y, 14, 30)[bare] * 0.65
    return g

def m_mud(X, Y):
    a = shade('#5a4632', X, Y, 9, 30, 0.45, 0.14)
    wet = fbm(X, Y, 70, 15) > 0.66; a[wet] = a[wet] * 0.62 + np.array([50, 56, 60]) * 0.38
    return specks(a, X, Y, 71, 0.05, [(90, 78, 60), (44, 36, 28)])

def m_ruts(X, Y, x0=0):
    """Two tractor ruts running north-south, 1.9 m apart, grass on the crown."""
    a = m_mud(X, Y); u = ((X - x0) % M(4.0)) / PPM
    crown = (u > 0.6) & (u < 1.6); g = m_pasture(X, Y); a[crown] = a[crown] * 0.3 + g[crown] * 0.7
    tread = ((u < 0.55) | (u > 1.65) & (u < 2.2)) & (((Y // 9) % 3) == 0); a[tread] *= 0.78
    return a

def m_plowed(X, Y):
    """Furrows 0.75 m apart running east-west: ridge light, trough dark and damp."""
    p = (Y % M(0.75)) / M(0.75); ridge = 0.78 + 0.42 * np.sin(p * np.pi) ** 1.5
    a = shade('#5e4a35', X, Y, 16, 24, 0.35, 0.22) * ridge[..., None]
    clod = rnd(X // 3, Y // 3, 17) > 0.93; a[clod] *= 1.25
    return a

def m_stubble(X, Y):
    """Grass-seed stubble: drill rows 0.18 m apart, short pale stalks over bare soil."""
    a = shade('#7a6744', X, Y, 18, 30, 0.35, 0.12)
    row = (Y % M(0.18)) < 5; stalk = row & (rnd(X // 3, Y // 6, 19) > 0.5)
    a[stalk] = shade('#c2a868', X, Y, 20, 26, 0.3, 0.2)[stalk]
    straw = fbm(X, Y, 40, 21) > 0.72; a[straw] = a[straw] * 0.5 + hx('#cdb57a') * 0.5
    return a

def m_leaf(X, Y):
    a = m_mud(X, Y) * 0.9 + shade('#56633c', X, Y, 22, 30) * 0.1
    r = rnd(X // 4, Y // 3, 23)
    for i, c in enumerate(LEAF):
        m = (r > 0.42 + i * 0.1) & (r <= 0.52 + i * 0.1); a[m] = np.array(c, float) * (0.8 + 0.3 * rnd(X, Y, 24 + i))[m][..., None]
    return a

def m_duff(X, Y):
    """Fir needle litter under a windbreak: dark, rusty, with cones."""
    a = shade('#4a3a2a', X, Y, 25, 18, 0.5, 0.25)
    nd = rnd(X // 1, Y // 4, 26) > 0.72; a[nd] = a[nd] * 0.6 + hx('#8a5a32') * 0.4
    cone = rnd(X // 14, Y // 10, 27) > 0.985; a[cone] = hx('#6a4a2c')
    return a

def m_bramble(X, Y):
    """Himalayan blackberry: dense dark mounds, almost no ground showing, a few late berries."""
    n = fbm(X, Y, 22, 28, 3); a = shade('#34452a', X, Y, 29, 14, 0.7, 0.3)
    a[n < 0.42] *= 0.45                                                       # deep gaps between canes
    hi = rnd(X // 3, Y // 3, 30) > 0.9; a[hi] = a[hi] * 0.6 + hx('#6b7a3e') * 0.4
    berry = rnd(X // 5, Y // 5, 31) > 0.992; a[berry] = hx('#2a1830')
    red = fbm(X, Y, 90, 32) > 0.7; a[red] = a[red] * 0.75 + hx('#8a3a24') * 0.25  # autumn turning
    return a

def m_cobble(X, Y):
    """River gravel bar: rounded grey-brown cobbles 4-12 cm with sand between."""
    a = shade('#8a8070', X, Y, 33, 40, 0.3, 0.1)
    for s, seed in ((10, 34), (6, 35)):
        cx, cy = X // s, Y // s; r = rnd(cx, cy, seed)
        fx, fy = (X % s) / s - 0.5, (Y % s) / s - 0.5; inside = fx * fx + fy * fy < 0.18
        stone = inside & (r > 0.35); tone = (0.65 + 0.6 * r)[..., None]
        a[stone] = (hx('#7d766c') * tone)[stone]; a[stone & (fy < -0.18)] *= 1.15   # top light
    return a

def m_shallow(X, Y):
    a = m_cobble(X, Y) * 0.55 + hx('#3c5a5a') * 0.45
    rip = np.sin(X / 23.0 + 3 * fbm(X, Y, 60, 36)) * np.sin(Y / 9.0); a[rip > 0.85] = a[rip > 0.85] * 0.7 + hx('#b8c4c0') * 0.3
    return a

def m_deep(X, Y):
    a = shade('#1f3438', X, Y, 37, 80, 0.35, 0.05)
    flow = vnoise(X * 0.12, Y * 1.0, 8, 38) > 0.78; a[flow] = a[flow] * 0.75 + hx('#5d7a78') * 0.25  # streaks with the current (north-south)
    return a

def m_asphalt_wet(X, Y):
    a = t_asphalt(X, Y) * 0.82
    n = fbm(X, Y, 90, 39); pud = n > 0.66; a[pud] = a[pud] * 0.55 + hx('#4a525a') * 0.45
    sky = pud & (fbm(X, Y, 30, 43) > 0.62); a[sky] = a[sky] * 0.7 + hx('#8a9098') * 0.3
    rim = (n > 0.63) & ~pud; a[rim] *= 0.85
    return a

def m_orchard(X, Y):
    """Mown alleys between hazelnut rows (rows 6 m apart, running north-south), husks and leaves under the trees."""
    a = m_pasture(X, Y); u = ((X + (fbm(X, Y, 60, 40) - 0.5) * M(1.4) + (BAYER[Y % 4, X % 4] - .5) * 14) % M(6)) / PPM
    under = (u < 1.5) | (u > 4.5); lf = m_leaf(X, Y); a[under] = a[under] * 0.25 + lf[under] * 0.75
    mow = (((X // M(0.9)) % 2) == 0) & ~under; a[mow] *= 1.06
    return a

def m_hopalley(X, Y):
    """Hop yard: bare cultivated soil along the rows (2.1 m apart) with a grass strip between."""
    u = ((X + (fbm(X, Y, 40, 41) - 0.5) * M(0.5) + (BAYER[Y % 4, X % 4] - .5) * 10) % M(2.1)) / PPM; a = m_mud(X, Y) * 1.05
    g = (u > 0.75) & (u < 1.35) & (fbm(X, Y, 30, 42) > 0.3); a[g] = m_pasture(X, Y)[g] * 0.9
    return a

MAT = dict(asphalt=t_asphalt, wet=m_asphalt_wet, concrete=lambda X, Y: t_concrete(X, Y, slab=1.5), gravel=t_gravel, pasture=m_pasture, cured=m_cured,
           lawn=m_lawn, mud=m_mud, ruts=m_ruts, plowed=m_plowed, stubble=m_stubble, leaf=m_leaf, duff=m_duff, bramble=m_bramble,
           cobble=m_cobble, shallow=m_shallow, deep=m_deep, orchard=m_orchard, hop=m_hopalley)
# how "tall" a material is at its edges: taller ones win the dithered border (grass creeps over gravel, not the reverse)
TALL = dict(bramble=1.0, cured=0.75, pasture=0.6, lawn=0.5, duff=0.55, leaf=0.5, orchard=0.55, hop=0.4, stubble=0.45, plowed=0.3, ruts=0.3,
            mud=0.25, gravel=0.2, cobble=0.2, concrete=0.1, asphalt=0.0, wet=0.0, shallow=0.05, deep=0.0)

# ------------------------------------------------------------------------------------------------ blending
def strip(bands, wm=20, hm=5, edge=0.6, seed=1):
    """bands: [(material, x_end_m)], left to right. Edges wobble by +-edge m and are dithered over ~0.5 m."""
    W, H = M(wm), M(hm); Y, X = np.mgrid[0:H, 0:W]; Y = Y + seed * 997
    out = np.zeros((H, W, 3)); xs = [0] + [b[1] for b in bands]
    lay = np.zeros((H, W), int)
    for i in range(1, len(bands)):
        b = M(xs[i]) + (fbm(X, Y, 120, seed * 10 + i) - 0.5) * 2 * M(edge) + (fbm(X, Y, 25, seed * 10 + i + 50) - 0.5) * M(0.35)
        a, c = bands[i - 1][0], bands[i][0]
        lean = (TALL[a] - TALL[c]) * M(0.35)                                     # the taller material spills over
        d = (X - b - lean) / M(0.25) + (BAYER[Y % 4, X % 4] - 0.5) * 1.6 + (rnd(X // 3, Y // 3, seed + i) - 0.5) * 1.4
        lay[(d > 0)] = i
    for i, (name, _) in enumerate(bands):
        m = lay == i
        if m.any():
            ys, xs_ = np.where(m); t = MAT[name](X[m][None], Y[m][None])[0]; out[ys, xs_] = t
    return np.clip(out, 0, 255).astype(np.uint8)

def save(a, name, props=None):
    im = Image.fromarray(a)
    if props: props(ImageDraw.Draw(im, 'RGBA'), im)
    im.save(f'{OUT}/{name}.png', optimize=True); return im

# ------------------------------------------------------------------------------------------------ props drawn over a strip
def fence_posts(x_m, hm=5, every=2.4):
    def f(d, im):
        x = M(x_m)
        for i in range(int(hm / every) + 1):
            y = M(0.6 + i * every); d.ellipse([x - 6, y - 6, x + 6, y + 6], fill=(92, 72, 50, 255), outline=(40, 30, 20, 255)); d.ellipse([x - 2, y - 7 + 5, x + 10, y + 7 + 5], fill=(0, 0, 0, 50))
        for k in (-2, 2): d.line([x + k, 0, x + k, im.height], fill=(70, 70, 72, 150), width=1)
    return f

def centre_line(x_m, hm=5):
    def f(d, im):
        x = M(x_m)
        for i in range(0, M(hm), M(3.0)): d.rectangle([x - 5, i, x + 5, i + M(1.5)], fill=(196, 170, 70, 210))
    return f

def curb(x_m):
    def f(d, im):
        x = M(x_m); d.rectangle([x - 8, 0, x + 8, im.height], fill=(150, 146, 136, 255)); d.line([x + 9, 0, x + 9, im.height], fill=(0, 0, 0, 90), width=3)
    return f

def leaves_over(x0, x1, n=260, seed=4):
    def f(d, im):
        rng = np.random.default_rng(seed)
        for _ in range(n):
            x, y = rng.uniform(M(x0), M(x1)), rng.uniform(0, im.height); c = LEAF[rng.integers(0, len(LEAF))]
            r = rng.integers(5, 9); d.ellipse([x - r, y - r * 0.6, x + r, y + r * 0.6], fill=(*c, 255))
    return f

def trunks(xs_m, hm=5, every=3.0, r=0.14, col=(78, 64, 50)):
    def f(d, im):
        for xm in xs_m:
            for i in range(int(hm / every) + 1):
                x, y, rr = M(xm), M(1 + i * every), M(r)
                d.ellipse([x - rr + 10, y - rr + 10, x + rr + 30, y + rr + 22], fill=(0, 0, 0, 60))
                d.ellipse([x - rr, y - rr, x + rr, y + rr], fill=(*col, 255), outline=(40, 32, 24, 255), width=3)
    return f

def poles(every_x=10.5, every_y=2.1 * 4, hm=5, wm=20):
    def f(d, im):
        for xm in np.arange(1.05, wm, 2.1 * 2):
            for ym in np.arange(0.8, hm, every_y / 2):
                x, y = M(xm), M(ym); d.ellipse([x - 9, y - 9, x + 9, y + 9], fill=(110, 92, 68, 255), outline=(50, 40, 30, 255), width=2)
        for xm in np.arange(1.05, wm, 2.1 * 2): d.line([M(xm), 0, M(xm), im.height], fill=(40, 40, 40, 110), width=2)   # trellis wire overhead
    return f

def chain(*fs):
    def f(d, im):
        for g in fs: g(d, im)
    return f

STRIPS = [
    ('road_edge', 'Road edge · Hwy 99E', [('asphalt', 5.5), ('gravel', 7.0), ('mud', 8.6), ('cured', 13.2), ('pasture', 20)],
     chain(centre_line(1.0), fence_posts(13.6))),
    ('riverbank', 'Riverbank · Willamette', [('pasture', 3.5), ('bramble', 7.2), ('mud', 9.0), ('cobble', 12.4), ('shallow', 16.0), ('deep', 20)], None),
    ('field_edge', 'Field edge · windbreak', [('plowed', 5.5), ('ruts', 9.0), ('duff', 13.0), ('cured', 14.6), ('stubble', 20)],
     trunks([10.4, 12.0], every=2.6, r=0.22, col=(84, 60, 44))),
    ('town_edge', 'Town edge · Oak Street', [('concrete', 3.0), ('lawn', 8.5), ('leaf', 12.5), ('gravel', 15.0), ('wet', 20)],
     chain(curb(3.0), leaves_over(7.5, 14.5), trunks([10.5], every=6, r=0.25))),
    ('orchard', 'Hazelnut orchard', [('orchard', 16.5), ('ruts', 20)], trunks([0.0, 6.0, 12.0], every=4.5, r=0.12)),
    ('hopyard', 'Hop yard', [('hop', 17.0), ('gravel', 20)], poles()),
]

if __name__ == '__main__':
    for i, (key, title, bands, props) in enumerate(STRIPS):
        im = save(strip(bands, seed=i + 1), key, props); print(key, im.size)
    # 1 m x 1 m true-scale chips of every material, in a row (the palette)
    Y, X = np.mgrid[0:M(1.6), 0:M(1.6)]
    for k, f in MAT.items(): Image.fromarray(np.clip(f(X + 5000, Y + 3000), 0, 255).astype(np.uint8)).save(f'{OUT}/chip_{k}.png', optimize=True)
    print('chips', len(MAT))
