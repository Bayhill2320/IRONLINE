"""Willamette Valley biome: ground/roof tiles, Main Street at game scale, time-of-day/weather grades, wildlife."""
import numpy as np, math, os
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import gaussian_filter
from engine import ramp, value_noise, BAYER, Sprite, grain, stripes, scale, OUTLINE

OUT = 'out/biome'; os.makedirs(OUT, exist_ok=True)


def R(h):
    return np.array(ramp(h))[:, :3]


def field(w, h, base, seed, cell=6, amp=1.4, fine=0.9, ox=0, oy=0):
    """Dithered noisy ground in one ramp -> (h, w, 3) uint8."""
    yy, xx = np.mgrid[0:h, 0:w]
    n = gaussian_filter(value_noise(w, h, cell, seed), 1.0)
    f = value_noise(w, h, 2, seed + 50)
    idx = 3 + (n - 0.5) * amp * 2 + (f - 0.5) * fine + BAYER[(yy + oy) % 4, (xx + ox) % 4] * 0.85 - 0.4
    return R(base)[np.clip(np.round(idx), 0, 6).astype(int)]


def blend_mask(w, h, seed, cell, thr, soft=1.0):
    n = gaussian_filter(value_noise(w, h, cell, seed), soft)
    n = (n - n.min()) / (np.ptp(n) + 1e-9)
    return n > thr


def specks(img, n, cols, seed, size=1, mask=None):
    rng = np.random.default_rng(seed)
    h, w = img.shape[:2]
    for _ in range(n):
        x, y = rng.integers(0, w - size), rng.integers(0, h - size)
        if mask is not None and not mask[y, x]:
            continue
        c = cols[rng.integers(0, len(cols))]
        img[y:y + size, x:x + rng.integers(1, size + 2)] = c
    return img


LEAF = [(196, 98, 34), (214, 140, 40), (170, 58, 36), (226, 172, 64), (140, 54, 30)]
GRASS, GOLD, MUD, GRAV, ASPH, CONC = '#56633c', '#a08a4a', '#5a4632', '#7c766a', '#3d3f42', '#8d8a82'


def t_grass(w, h, s=1, gold=0.18):
    a = field(w, h, GRASS, s, cell=9, amp=0.7, fine=1.1).astype(float)
    g = gaussian_filter(value_noise(w, h, 22, s + 3), 3)
    g = (g - g.min()) / (np.ptp(g) + 1e-9)
    t = np.clip((g - (1 - gold * 2)) * 2.5, 0, 1)[..., None] * 0.55
    a = a * (1 - t) + field(w, h, GOLD, s + 9, cell=9, amp=0.6) * t
    rng = np.random.default_rng(s)
    for _ in range(w * h // 7):  # grass blades
        x, y = rng.integers(0, w), rng.integers(0, h - 2)
        c = a[y, x] * (1.22 if rng.random() < 0.5 else 0.74)
        a[y:y + 2, x] = c
    return a.clip(0, 255).astype(int)


def t_gold(w, h, s=2):
    a = field(w, h, GOLD, s, cell=9, amp=0.6, fine=1.0).astype(float)
    rng = np.random.default_rng(s)
    for _ in range(w * h // 5):
        x, y = rng.integers(0, w), rng.integers(0, h - 3)
        a[y:y + 3, x] = a[y, x] * (1.2 if rng.random() < 0.5 else 0.72)
    return a.clip(0, 255).astype(int)


def t_leaves(w, h, s=3, base=None, dens=None, n=9):
    a = t_grass(w, h, s) if base is None else base.copy()
    rng = np.random.default_rng(s)
    if dens is None:
        dens = gaussian_filter(value_noise(w, h, 14, s + 7), 2)
    for _ in range(w * h // n):
        x, y = rng.integers(0, w - 2), rng.integers(0, h - 2)
        if rng.random() > dens[y, x] * 1.4:
            continue
        c = np.array(LEAF[rng.integers(0, len(LEAF))])
        a[y, x:x + 2] = c; a[y + 1, x] = (c * 0.7).astype(int)
    return a


def t_mud(w, h, s=4):
    a = field(w, h, MUD, s, cell=5, amp=1.6)
    pud = blend_mask(w, h, s + 2, 9, 0.78, 1.4)
    a[pud] = (a[pud] * 0.55 + np.array([70, 82, 96]) * 0.45).astype(int)
    for y in range(4, h, 9):  # tire ruts
        a[y:y + 2, :] = (a[y:y + 2, :] * 0.72).astype(int)
    return a


def t_gravel(w, h, s=5):
    a = field(w, h, GRAV, s, cell=2, amp=1.0, fine=1.6)
    return specks(a, w * h // 18, [(150, 144, 132), (70, 66, 60), (110, 104, 94)], s, 1)


def t_asphalt(w, h, s=6, wet=0.0, cracks=True):
    a = field(w, h, ASPH, s, cell=4, amp=0.8, fine=1.2)
    if cracks:
        im = Image.fromarray(a.astype(np.uint8)); d = ImageDraw.Draw(im)
        rng = np.random.default_rng(s)
        for _ in range(max(1, w * h // 2500)):
            x, y = rng.integers(0, w), rng.integers(0, h); pts = [(x, y)]
            for _ in range(rng.integers(3, 7)):
                x += rng.integers(-6, 7); y += rng.integers(-6, 7); pts.append((x, y))
            d.line(pts, fill=(28, 29, 31), width=1)
            if rng.random() < 0.6:
                d.point([(p[0] + 1, p[1]) for p in pts], fill=(70, 92, 48))  # weeds in cracks
        a = np.asarray(im).copy()
    if wet:
        m = blend_mask(w, h, s + 11, 14, 1 - wet * 0.45, 1.5)
        a[m] = (a[m] * 0.6 + np.array([96, 108, 122]) * 0.4).astype(int)
    return a


def t_concrete(w, h, s=7, slab=16):
    a = field(w, h, CONC, s, cell=6, amp=0.6, fine=0.8)
    a[::slab, :] = (a[::slab, :] * 0.7).astype(int); a[:, ::slab] = (a[:, ::slab] * 0.7).astype(int)
    m = blend_mask(w, h, s, 8, 0.8)
    a[m] = (a[m] * 0.85).astype(int)
    return a


def t_stubble(w, h, s=8):
    a = field(w, h, '#b09a5c', s, cell=7, amp=0.7)
    for x in range(0, w, 5):
        a[:, x] = (a[:, x] * 0.78).astype(int)
    return specks(a, w * h // 30, [(210, 190, 130), (120, 104, 60)], s)


def t_plowed(w, h, s=9):
    a = field(w, h, '#4a3a2a', s, cell=5, amp=1.0)
    for y in range(h):
        if (y // 3) % 2 == 0:
            a[y] = (a[y] * 1.22).clip(0, 255).astype(int)
    return a


def t_orchard(w, h, s=10):
    a = t_grass(w, h, s)
    for y in range(0, h, 4):
        a[y:y + 1] = (a[y:y + 1] * 0.86).astype(int)  # mowed stripes
    return t_leaves(w, h, s, a)


def t_water(w, h, s=11):
    a = field(w, h, '#34505c', s, cell=10, amp=0.8, fine=0.5)
    yy, xx = np.mgrid[0:h, 0:w]
    rip = (np.sin(xx * 0.5 + np.sin(yy * 0.3) * 2) > 0.92) & (BAYER[yy % 4, xx % 4] > 0.4)
    a[rip] = (a[rip] * 1.35).clip(0, 255).astype(int)
    return a


def t_bramble(w, h, s=12):
    sp = Sprite(w, h)
    rng = np.random.default_rng(s)
    sp.add([('circ', (int(rng.integers(0, w)), int(rng.integers(0, h))), int(rng.integers(4, 9))) for _ in range(w * h // 40)],
           [ramp('#3e4a2c'), ramp('#5a2a3a'), ramp('#6a6a30')], R=4, sel=(value_noise(w, h, 4, s) * 3).astype(int), tex=grain(w, h, s, 0.6))
    base = Image.fromarray(t_grass(w, h, s).astype(np.uint8)).convert('RGBA')
    base.alpha_composite(sp.render(outline=False)); return np.asarray(base)[..., :3]


# --- roofs (top-down)
def t_roof_tar(w, h, s=13):
    a = field(w, h, '#55524c', s, cell=3, amp=0.6, fine=1.4)
    m = blend_mask(w, h, s, 9, 0.76)
    a[m] = (a[m] * 0.6 + np.array([60, 66, 70]) * 0.4).astype(int)  # standing water
    return a


def t_roof_shingle(w, h, s=14, base='#4d4a48'):
    a = field(w, h, base, s, cell=4, amp=0.5, fine=0.9)
    for y in range(0, h, 4):
        a[y] = (a[y] * 0.68).astype(int)
        off = 3 if (y // 4) % 2 else 0
        a[y:y + 4, off::7] = (a[y:y + 4, off::7] * 0.82).astype(int)
    m = blend_mask(w, h, s + 1, 3, 0.86, 0.4) & (np.random.default_rng(s).random((h, w)) < 0.6)
    a[m] = (a[m] * 0.55 + np.array([84, 98, 52]) * 0.45).astype(int)  # moss specks
    return a


def t_roof_metal(w, h, s=15):
    a = field(w, h, '#6e7276', s, cell=8, amp=0.5, fine=0.3)
    for x in range(w):
        if x % 4 == 0: a[:, x] = (a[:, x] * 0.7).astype(int)
        if x % 4 == 1: a[:, x] = (a[:, x] * 1.18).clip(0, 255).astype(int)
    rng = np.random.default_rng(s)
    rust = np.zeros((h, w), bool)
    for _ in range(w // 3):
        x, y = rng.integers(0, w), rng.integers(0, h)
        rust[y:y + rng.integers(6, 30), x:x + rng.integers(1, 3)] = True
    rust |= blend_mask(w, h, s, 5, 0.86)
    a[rust] = (a[rust] * 0.45 + np.array([122, 66, 36]) * 0.55).astype(int)
    return a


def t_brick(w, h, s=16):
    a = field(w, h, '#7a3e2e', s, cell=3, amp=0.6, fine=1.0)
    for y in range(h):
        if y % 4 == 3: a[y] = (130, 120, 108)
        else:
            off = 4 if (y // 4) % 2 else 0
            a[y, off::8] = (130, 120, 108)
    return a


def t_siding(w, h, s=17, base='#b9b3a2'):
    a = field(w, h, base, s, cell=8, amp=0.4, fine=0.4)
    for y in range(0, h, 3):
        a[y] = (a[y] * 0.72).astype(int)
    peel = blend_mask(w, h, s, 5, 0.78)
    a[peel] = (a[peel] * 0.55 + np.array([110, 90, 66]) * 0.45).astype(int)
    return a


def t_floor_checker(w, h, s=18):
    yy, xx = np.mgrid[0:h, 0:w]
    a = np.where((((xx // 6) + (yy // 6)) % 2 == 0)[..., None], np.array([196, 190, 176]), np.array([46, 48, 52])).astype(float)
    a *= (0.86 + 0.14 * value_noise(w, h, 5, s))[..., None]
    return a.astype(int)


def t_floor_wood(w, h, s=19):
    a = field(w, h, '#7a5a3a', s, cell=10, amp=0.5, fine=0.6)
    for y in range(0, h, 4): a[y] = (a[y] * 0.7).astype(int)
    return a


TILES = [('Grass, early autumn', t_grass), ('Dry gold grass', t_gold), ('Leaf litter', t_leaves), ('Mud, tire ruts', t_mud),
         ('Gravel', t_gravel), ('Asphalt, cracked', lambda w, h: t_asphalt(w, h, 6)), ('Asphalt, wet', lambda w, h: t_asphalt(w, h, 7, 0.9)),
         ('Sidewalk', t_concrete), ('Grass-seed stubble', t_stubble), ('Plowed field', t_plowed), ('Hazelnut orchard', t_orchard),
         ('River', t_water), ('Blackberry bramble', t_bramble), ('Roof: tar and gravel', t_roof_tar), ('Roof: shingle, moss', t_roof_shingle),
         ('Roof: barn metal', t_roof_metal), ('Wall: brick', t_brick), ('Wall: clapboard', t_siding), ('Floor: diner', t_floor_checker),
         ('Floor: wood', t_floor_wood)]


def tiles_sheet(px=48):
    for i, (n, f) in enumerate(TILES):
        a = np.clip(f(px, px), 0, 255).astype(np.uint8)
        Image.fromarray(a[..., :3]).save(f'{OUT}/tile_{i:02d}.png')
    return [n for n, _ in TILES]


# ------------------------------------------------------------------ props
def tree(sp_list, cx, cy, r, kind, seed):
    W = H = r * 2 + 8
    sp = Sprite(W, H)
    rng = np.random.default_rng(seed)
    blobs = [('circ', (W // 2, H // 2), int(r * 0.72))] + [('circ', (int(W / 2 + math.cos(a) * r * 0.45), int(H / 2 + math.sin(a) * r * 0.45)), int(r * rng.uniform(0.42, 0.58)))
                                                           for a in np.linspace(0, 2 * math.pi, 7, endpoint=False) + rng.uniform(0, 1)]
    if kind == 'maple':
        mats = [ramp('#5e6c34'), ramp('#7a7a32'), ramp('#c98a2a'), ramp('#b4561e'), ramp('#9a3a22')]
    elif kind == 'oak':
        mats = [ramp('#5f6a34'), ramp('#7a7a38'), ramp('#9a8a40'), ramp('#4c5a30')]
    elif kind == 'fir':
        mats = [ramp('#2f4232'), ramp('#3a4e36')]
        blobs = [('poly', [(W // 2 + math.cos(a) * (r if i % 2 == 0 else r * 0.55), H // 2 + math.sin(a) * (r if i % 2 == 0 else r * 0.55)) for i, a in enumerate(np.linspace(0, 2 * math.pi, 18, endpoint=False))])]
    else:  # hazel / small
        mats = [ramp('#6a7038'), ramp('#8a7a3a')]
    nz = gaussian_filter(value_noise(W, H, 4, seed), 0.8)
    sel = ((nz ** (2.2 if kind == 'maple' else 1)) * len(mats) * 1.1).astype(int)
    sp.add(blobs, mats, R=max(4, r // 2), sel=sel, tex=grain(W, H, seed, 0.55))
    sp_list.append((sp.render(), cx - W // 2, cy - H // 2, max(4, r // 3)))


def car(sp_list, cx, cy, ang, col, seed, kind='sedan', open_door=False, burned=False):
    L_, Wd = dict(sedan=(54, 22), pickup=(64, 25), apc=(92, 34))[kind]
    S = 110
    sp = Sprite(S, S)
    x0, y0 = S // 2 - L_ // 2, S // 2 - Wd // 2
    body = ramp('#2a2624') if burned else ramp(col)
    g = dict(scuff=0.12, dirt=0.35, rust=0.3 if burned else 0.06, seed=seed)
    if kind == 'apc':
        for i in range(4):
            for yy_ in (y0 - 3, y0 + Wd - 2):
                sp.add([('rrect', (x0 + 10 + i * 20, yy_, x0 + 22 + i * 20, yy_ + 6), 2)], ramp('#1e1e1e'), R=2)
        sp.add([('poly', [(x0, y0 + 6), (x0 + 8, y0), (x0 + L_, y0), (x0 + L_, y0 + Wd), (x0 + 8, y0 + Wd), (x0, y0 + Wd - 6)])], body, R=6, grit=g, tex=grain(S, S, seed, 0.4))
        sp.add([('circ', (x0 + 40, y0 + Wd // 2), 9)], body, R=5, grit=g)
        sp.add([('line', [(x0 + 40, y0 + Wd // 2), (x0 + 6, y0 + Wd // 2 - 14)], 3)], ramp('#2a2826'), R=1)  # barrel, slewed
        for hx_ in (x0 + 58, x0 + 74):
            sp.add([('rrect', (hx_, y0 + 6, hx_ + 10, y0 + 14), 2)], ramp('#1a1918'), R=1)
    else:
        sp.add([('rrect', (x0, y0, x0 + L_, y0 + Wd), 6)], body, R=5, grit=g)
        glass = ramp('#2c3640') if not burned else ramp('#1c1a18')
        if kind == 'sedan':
            sp.add([('rrect', (x0 + 15, y0 + 3, x0 + 39, y0 + Wd - 3), 4)], glass, R=3)
            sp.add([('rect', (x0 + 20, y0 + 4, x0 + 33, y0 + Wd - 4))], body, R=2, grit=g)  # roof panel
        else:
            sp.add([('rrect', (x0 + 32, y0 + 2, x0 + L_ - 2, y0 + Wd - 2), 2)], ramp('#3a3530'), R=2, tex=stripes(S, S, 3, 1, -0.6))
            sp.add([('rrect', (x0 + 10, y0 + 3, x0 + 28, y0 + Wd - 3), 3)], glass, R=3)
            sp.add([('rect', (x0 + 14, y0 + 4, x0 + 24, y0 + Wd - 4))], body, R=2)
    if open_door:
        sp.add([('poly', [(x0 + 16, y0 + Wd), (x0 + 28, y0 + Wd), (x0 + 30, y0 + Wd + 9), (x0 + 19, y0 + Wd + 7)])], body, R=1)
    im = sp.render().rotate(ang, resample=Image.NEAREST)
    sp_list.append((im, cx - S // 2, cy - S // 2, 4))


def box(sp_list, x, y, w, h, col, R_=3, tex=None, seed=0, grit=None, sh=3):
    sp = Sprite(w + 4, h + 4)
    sp.add([('rect', (2, 2, w + 1, h + 1))], ramp(col), R=R_, tex=tex, grit=grit)
    sp_list.append((sp.render(), x - 2, y - 2, sh))


def circle(sp_list, x, y, r, col, R_=None, sh=2, tex=None):
    sp = Sprite(r * 2 + 4, r * 2 + 4)
    sp.add([('circ', (r + 2, r + 2), r)], ramp(col), R=R_ or r, tex=tex)
    sp_list.append((sp.render(), x - r - 2, y - r - 2, sh))


def paste_props(base, props):
    for im, x, y, sh in props:
        a = np.asarray(im)[..., 3] > 0
        s = Image.new('RGBA', im.size, (0, 0, 0, 0))
        s.putalpha(Image.fromarray((a * 95).astype(np.uint8)))
        base.alpha_composite(s, (x + sh, y + sh))
        base.alpha_composite(im, (x, y))


# ------------------------------------------------------------------ Main Street  (scale: 12 px = 1 m)
W, H = 800, 450
MAPLES = [(52, 430, 40), (612, 424, 34), (196, 186, 16), (742, 184, 15)]
PLAYER = (262, 128)


def leaf_density(w, h):
    yy, xx = np.mgrid[0:h, 0:w]
    dn = np.zeros((h, w))
    for x, y, r in MAPLES:
        dn += np.clip(1 - np.hypot(xx - x, yy - y) / (r * 2.4), 0, 1) ** 1.3
    dn += 0.55 * ((np.abs(yy - 200) < 4) | (np.abs(yy - 288) < 4))  # drifted against curbs
    dn *= 0.6 + 0.6 * gaussian_filter(value_noise(w, h, 10, 3), 2)
    return dn + 0.02


def storefront(base, props, x, y0, w, kind, awning=None, seed=0, sign=None):
    """North-side building: roof from y0 to 170, awning over sidewalk."""
    h = 170 - y0
    tile = dict(tar=t_roof_tar, shingle=t_roof_shingle, metal=t_roof_metal)[kind](w, h, seed)
    if kind == 'shingle':
        tile = tile.astype(float); tile[:, :w // 2] *= 1.12; tile[:, w // 2:] *= 0.82; tile = tile.clip(0, 255)
    r = Image.fromarray(tile.astype(np.uint8)).convert('RGBA'); rd = ImageDraw.Draw(r)
    rd.rectangle((0, 0, w - 1, h - 1), outline=(30, 30, 32), width=2)
    if kind == 'tar':
        rd.rectangle((2, 2, w - 3, h - 3), outline=(126, 120, 110), width=3)
        rd.line((3, h - 4, w - 4, h - 4), fill=(150, 144, 132), width=2)  # lit parapet front
    if kind == 'shingle':
        rd.line((w // 2, 0, w // 2, h), fill=(40, 38, 36), width=2)
    s = Image.new('RGBA', r.size, (0, 0, 0, 0)); s.putalpha(120)
    base.alpha_composite(s, (x + 7, y0 + 7)); base.alpha_composite(r, (x, y0))
    if kind == 'tar':
        rng = np.random.default_rng(seed)
        box(props, x + int(rng.integers(12, w - 50)), y0 + 40 + int(rng.integers(0, 40)), 30, 22, '#8a8c88', 2, stripes(34, 26, 2, 1, -0.5))
        circle(props, x + 18, y0 + h - 30, 5, '#6a6c6a')
        box(props, x + w - 44, y0 + 20, 22, 22, '#7d8a90', 2, tex=stripes(26, 26, 4, 0, -0.5))  # skylight
    if awning:
        aw = Image.new('RGBA', (w - 8, 16)); ad = ImageDraw.Draw(aw)
        for i in range(0, w - 8, 8):
            ad.rectangle((i, 0, i + 3, 15), fill=awning[0]); ad.rectangle((i + 4, 0, i + 7, 15), fill=awning[1])
        ad.line((0, 15, w - 8, 15), fill=(20, 20, 20), width=1)
        if awning[2]:  # torn: rip a chunk out
            ad.polygon([(w // 2 - 10, 16), (w // 2 + 6, 3), (w // 2 + 18, 16)], fill=(0, 0, 0, 0))
        s = Image.new('RGBA', aw.size, (0, 0, 0, 0)); s.putalpha(Image.fromarray((np.asarray(aw)[..., 3] > 0).astype(np.uint8) * 90))
        base.alpha_composite(s, (x + 4 + 4, 170 + 5)); base.alpha_composite(aw, (x + 4, 170))


def main_street():
    dens = leaf_density(W, H)
    img = t_grass(W, H, 21, gold=0.22).astype(float)
    ry0, ry1 = 200, 288
    img[ry0:ry1] = t_asphalt(W, ry1 - ry0, 22, 0.25)
    for x in range(10, W, 46):
        img[243:245, x:x + 22] = img[243:245, x:x + 22] * 0.4 + np.array([172, 142, 62]) * 0.6
    img[ry0 - 2:ry0] = (150, 146, 138); img[ry1:ry1 + 2] = (150, 146, 138)
    img[170:ry0 - 2] = t_concrete(W, ry0 - 2 - 170, 23)
    img[ry1 + 2:322] = t_concrete(W, 322 - ry1 - 2, 24)
    img[322:450, 520:604] = t_asphalt(84, 128, 25, 0.2)               # cross street
    img[330:450, 640:800] = t_gravel(160, 120, 26)                      # feed store lot
    img[332:450, 20:250] = t_asphalt(230, 118, 27, 0.15)                # parking lot
    for x in range(30, 250, 30):
        img[338:378, x:x + 1] = (150, 146, 130)
    img = t_leaves(W, H, 28, img.astype(int), dens, n=5).astype(float)
    base = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).convert('RGBA')
    props = []

    # north row (roofs run off the top of the frame)
    storefront(base, props, 0, -20, 150, 'tar', ((54, 92, 62), (196, 192, 180), False), 101)
    storefront(base, props, 342, 0, 112, 'tar', None, 103)
    storefront(base, props, 466, -40, 176, 'shingle', None, 104)
    storefront(base, props, 654, 10, 146, 'metal', ((150, 60, 44), (200, 186, 160), True), 105)

    # Ray's Diner: roof faded, interior visible (x 160..330)
    x, y, w, h = 160, -10, 172, 180
    base.paste(Image.fromarray(t_floor_checker(w, h).astype(np.uint8)), (x, y))
    d = ImageDraw.Draw(base)
    WALL = (58, 54, 50); GLASS = (128, 158, 170)
    d.rectangle((x, y, x + 5, y + h), fill=WALL); d.rectangle((x + w - 5, y, x + w, y + h), fill=WALL)
    d.rectangle((x, y + h - 5, x + w, y + h), fill=WALL)
    for wx in (x + 12, x + 44, x + 118, x + 146):
        d.rectangle((wx, y + h - 5, wx + 22, y + h), fill=GLASS)
    d.rectangle((x + 146, y + h - 5, x + 168, y + h), fill=WALL)      # one window smashed out ...
    base.paste(Image.fromarray(t_floor_checker(20, 5).astype(np.uint8)), (x + 80, y + h - 5))  # door gap
    d.line((x + 80, y + h, x + 92, y + h + 13), fill=(110, 80, 52), width=3)
    rng = np.random.default_rng(3)
    for _ in range(40):                                                 # ... glass on the sidewalk
        d.point((x + 146 + rng.integers(0, 24), y + h + 1 + rng.integers(0, 14)), fill=(196, 220, 226))
    d.rectangle((x, y + 52, x + w, y + 56), fill=WALL)                  # kitchen wall + pass door
    base.paste(Image.fromarray(t_floor_checker(16, 5).astype(np.uint8)), (x + 120, y + 52))
    box(props, x + 12, y + 18, 42, 9, '#9a9c9e', 2, sh=1)                 # grill line 3.5 m
    box(props, x + 100, y + 18, 34, 9, '#8e9294', 2, sh=1)
    box(props, x + 140, y + 16, 12, 22, '#b8bcbe', 2, sh=1)                # fridge
    box(props, x + 20, y + 72, 110, 8, '#9b4a34', 2, stripes(114, 12, 4, 1, -0.4), sh=1)   # counter 0.7 m deep
    for sx in range(x + 26, x + 128, 9):
        circle(props, sx, y + 87, 2, '#b8423a', R_=2, sh=1)                 # stools 0.4 m
    BOOTHS = (x + 12, x + 44, x + 112, x + 144)
    for bx in BOOTHS:                                                       # booth: seat / 0.75 m table / seat
        box(props, bx, y + 140, 14, 5, '#8c3a30', 2, sh=1); box(props, bx + 1, y + 146, 12, 9, '#d8d2c2', 2, sh=1)
        box(props, bx, y + 156, 14, 5, '#8c3a30', 2, sh=1)
    for tx_ in (x + 70, x + 92):                                            # free tables + chairs
        box(props, tx_, y + 112, 10, 10, '#d8d2c2', 2, sh=1)
        for cx_, cy_ in ((tx_ - 5, y + 114), (tx_ + 11, y + 114)):
            box(props, cx_, cy_, 4, 5, '#6a4a32', 1, sh=1)
    paste_props(base, props); props = []
    d = ImageDraw.Draw(base)
    for bx in BOOTHS:                                                       # table still set: two plates, a mug
        d.rectangle((bx + 3, y + 148, bx + 5, y + 150), fill=(246, 244, 238)); d.rectangle((bx + 9, y + 151, bx + 11, y + 153), fill=(246, 244, 238))
        d.point([(bx + 8, y + 148)], fill=(110, 56, 36))
    roof_ghost = Image.fromarray(t_roof_tar(w, h, 99).astype(np.uint8)).convert('RGBA')
    roof_ghost.putalpha(40); base.alpha_composite(roof_ghost, (x, y))
    # red-and-white awning stays (it is outside)
    storefront_aw = Image.new('RGBA', (1, 1))
    aw = Image.new('RGBA', (w - 8, 16)); ad = ImageDraw.Draw(aw)
    for i in range(0, w - 8, 8):
        ad.rectangle((i, 0, i + 3, 15), fill=(160, 46, 40)); ad.rectangle((i + 4, 0, i + 7, 15), fill=(206, 200, 188))
    aw.putalpha(150); base.alpha_composite(aw, (x + 4, 170))

    # south row
    for x2, y2, w2, h2, kind, sd in [(266, 336, 140, 120, 'tar', 106), (420, 342, 90, 110, 'shingle', 107)]:
        tile = (t_roof_tar if kind == 'tar' else t_roof_shingle)(w2, h2, sd)
        if kind == 'shingle':
            tile = tile.astype(float); tile[:h2 // 2] *= 1.12; tile[h2 // 2:] *= 0.82; tile = tile.clip(0, 255)
        r = Image.fromarray(tile.astype(np.uint8)).convert('RGBA'); rd = ImageDraw.Draw(r)
        rd.rectangle((0, 0, w2 - 1, h2 - 1), outline=(30, 30, 32), width=2)
        if kind == 'tar': rd.rectangle((2, 2, w2 - 3, h2 - 3), outline=(126, 120, 110), width=3)
        else: rd.line((0, h2 // 2, w2, h2 // 2), fill=(40, 38, 36), width=2)
        s = Image.new('RGBA', r.size, (0, 0, 0, 0)); s.putalpha(120)
        base.alpha_composite(s, (x2 + 7, y2 + 7)); base.alpha_composite(r, (x2, y2))
    d = ImageDraw.Draw(base)
    d.rectangle((300, 322, 306, 336), fill=(150, 146, 138))             # post office steps / flagpole
    d.line((332, 330, 332, 316), fill=(120, 120, 120), width=2)
    for fx in range(414, 516, 5):                                       # picket fence
        d.rectangle((fx, 330, fx + 2, 332), fill=(214, 208, 196))
    d.ellipse((452, 320, 458, 326), outline=(26, 26, 26), width=1); d.ellipse((464, 321, 470, 327), outline=(26, 26, 26), width=1)  # kid's bike 1.5 m
    d.line((455, 323, 467, 324), fill=(200, 50, 50), width=1)

    # vehicles
    car(props, 60, 392, 90, '#6b7a8a', 31, open_door=True)
    car(props, 120, 388, 92, '#8a8060', 32)
    car(props, 212, 398, 88, '#4a5a48', 33, 'pickup')
    car(props, 392, 222, 4, '#9a3a2e', 34, burned=True)
    car(props, 680, 264, -172, '#c9c2b0', 35, 'pickup', open_door=True)
    car(props, 560, 232, 24, '#3f4a5a', 36)
    car(props, 562, 410, 74, '#4e5440', 37, 'apc', burned=True)         # knocked-out Coalition APC in the cross street
    # street furniture
    box(props, 318, 300, 12, 7, '#9aa0a4', 1, sh=2)                      # tipped cart
    box(props, 150, 186, 7, 7, '#2f5a8a', 2, sh=2)                       # newspaper box
    box(props, 504, 300, 6, 4, '#3a4a7a', 1, sh=2)                       # mailbox
    for px_ in (40, 300, 560, 790):
        circle(props, px_, 192, 2, '#5a4a3a', R_=2, sh=9)
    sp = Sprite(70, 20)                                                  # old sandbag wall: 0.6 x 0.3 m bags
    sp.add([('rrect', (2 + i * 7, 2, 8 + i * 7, 5), 1) for i in range(9)] + [('rrect', (5 + i * 7, 6, 11 + i * 7, 9), 1) for i in range(8)] +
           [('rrect', (2 + i * 7, 10, 8 + i * 7, 13), 1) for i in range(9)], ramp('#8a7a56'), R=2, grit=dict(dirt=0.4, seed=9))
    props.append((sp.render(), 618, 300, 2))
    for (tx, ty, tr), k in zip(MAPLES, ('maple', 'maple', 'maple', 'maple')):
        tree(props, tx, ty, tr, k, tx)
    tree(props, 262, 446, 26, 'oak', 42); tree(props, 796, 372, 38, 'fir', 44)
    br = Image.fromarray(t_bramble(70, 130, 47).astype(np.uint8)).convert('RGBA')
    bm = Image.new('L', (70, 130), 0); ImageDraw.Draw(bm).ellipse((0, 0, 90, 130), fill=255)
    br.putalpha(bm); base.alpha_composite(br, (736, 318))
    paste_props(base, props)
    d = ImageDraw.Draw(base)
    d.line((40, 192, 300, 194), fill=(24, 24, 24)); d.line((300, 192, 440, 236, 560, 192), fill=(24, 24, 24)); d.line((560, 192, 790, 193), fill=(24, 24, 24))
    for _ in range(14):
        d.point((640 + rng.integers(-14, 30), 292 + rng.integers(-10, 4)), fill=(192, 158, 72))
    from micro import animal, place as mplace
    for cx, cy, an in ((470, 262, 10), (479, 268, 200), (465, 270, 120)):  # crows (0.45 m)
        mplace(base, animal('crow', an), cx, cy, 40)
    return base


# ------------------------------------------------------------------ wildlife sprites (game scale, shown large)
def deer(flee=False):
    sp = Sprite(48, 48)
    sp.add([('ell', (12, 18, 36, 30))], ramp('#8a6a46'), R=5)
    sp.add([('ell', (32, 20, 42, 28))], ramp('#8a6a46'), R=3)
    sp.add([('ell', (10, 21, 15, 27))], ramp('#e6dccb'), R=2)  # white tail flag
    sp.add([('poly', [(38, 19), (41, 14), (40, 20)]), ('poly', [(38, 29), (41, 34), (40, 28)])], ramp('#6e5236'), R=1)
    return sp.render()


def crow(spread=False):
    sp = Sprite(24, 24)
    if spread:
        sp.add([('poly', [(12, 11), (2, 4), (4, 9)]), ('poly', [(12, 13), (2, 20), (4, 15)])], ramp('#26272b'), R=1)
    sp.add([('ell', (7, 9, 17, 15))], ramp('#26272b'), R=3)
    sp.add([('poly', [(17, 11), (20, 12), (17, 13)])], ramp('#3a3a3a'), R=1)
    return sp.render()


def dog():
    sp = Sprite(40, 40)
    sp.add([('ell', (10, 15, 30, 25))], ramp('#9a7a52'), R=5, grit=dict(dirt=0.4, seed=3))
    sp.add([('ell', (27, 15, 36, 24))], ramp('#9a7a52'), R=3)
    sp.add([('line', [(10, 20), (4, 17)], 2)], ramp('#7a5e3e'), R=1)
    return sp.render()


def wildlife():
    """True-scale lineup: person, prone person, deer, dog, crows, door width, sedan."""
    from micro import person, animal, place as mplace
    out = Image.new('RGBA', (220, 60), (0, 0, 0, 0))
    mplace(out, person('operator', 0), 20, 30, 60); mplace(out, person('operator', 0, 'prone'), 58, 30, 60)
    mplace(out, animal('deer', 0), 104, 30, 60); mplace(out, animal('dog', 0), 140, 30, 60)
    mplace(out, animal('crow', 0), 160, 26, 60); mplace(out, animal('crow', 30), 168, 34, 60)
    props = []; car(props, 200, 30, 90, '#6b7a8a', 5); paste_props(out, props)
    return out


# ------------------------------------------------------------------ grades
def grade(im, mode, player=PLAYER):
    a = np.asarray(im.convert('RGB')).astype(float) / 255
    h, w = a.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    if mode == 'day':
        a = a * np.array([1.02, 1.0, 0.96])
    elif mode == 'dusk':
        lum = a.mean(2, keepdims=True)
        a = (a * 0.7 + lum * 0.3) * np.array([1.12, 0.86, 0.66]) * 0.82
        a += np.array([0.08, 0.03, 0.0]) * (1 - yy / h)[..., None]
    elif mode == 'night':
        lum = a.mean(2, keepdims=True)
        a = (a * 0.25 + lum * 0.75) * np.array([0.42, 0.52, 0.78]) * 0.42
        # flashlight cone from the player toward the diner door + fire barrel glow
        px, py = player
        ang = np.arctan2(yy - py, xx - px); dist = np.hypot(xx - px, yy - py)
        tgt = math.atan2(250 - py, 262 - px)
        dif = np.abs((ang - tgt + np.pi) % (2 * np.pi) - np.pi)
        cone = np.clip(1 - dif / 0.42, 0, 1) * np.clip(1 - dist / 230, 0, 1)
        cone = gaussian_filter(cone, 2) * 1.8
        fire = np.clip(1 - np.hypot(xx - 600, yy - 312) / 70, 0, 1) ** 1.6 * 1.6
        orig = np.asarray(im.convert('RGB')).astype(float) / 255
        a = a + orig * cone[..., None] * np.array([1.0, 0.98, 0.9]) + orig * fire[..., None] * np.array([1.4, 0.8, 0.4])
        a += fire[..., None] * np.array([0.16, 0.06, 0.0])
    elif mode == 'rain':
        lum = a.mean(2, keepdims=True)
        a = (a * 0.55 + lum * 0.45) * np.array([0.82, 0.88, 0.96]) * 0.74
        wet = blend_mask(w, h, 77, 16, 0.6, 2)
        a[wet] = a[wet] * 0.8 + np.array([0.18, 0.2, 0.24]) * 0.4
        rng = np.random.default_rng(5)
        rain = np.zeros((h, w))
        for _ in range(w * h // 90):
            x, y = rng.integers(0, w - 3), rng.integers(0, h - 8)
            for k in range(6):
                rain[y + k, x + k // 3] = 1
        a = a + rain[..., None] * 0.16
        for _ in range(60):  # splash rings in puddles
            x, y = rng.integers(2, w - 4), rng.integers(2, h - 4)
            if wet[y, x]: a[y, x - 1:x + 2] += 0.12
    a = np.clip(a, 0, 1)
    if mode != 'day':  # vignette
        v = 1 - 0.35 * (((xx - w / 2) / (w / 2)) ** 2 + ((yy - h / 2) / (h / 2)) ** 2) / 2
        a *= v[..., None]
    return Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))


if __name__ == '__main__':
    names = tiles_sheet()
    ms = main_street()
    from micro import person, animal, place as mplace
    props = []; circle(props, 600, 312, 3, '#4a4440', R_=3, sh=2); paste_props(ms, props)       # fire barrel 0.6 m
    ImageDraw.Draw(ms).rectangle((599, 311, 601, 313), fill=(240, 150, 50))
    mplace(ms, person('operator', 72), *PLAYER)                                                     # you, inside the diner
    mplace(ms, person('coalition', 180), 612, 320); mplace(ms, person('coalition', 205, 'stand'), 592, 324)  # two at the fire
    mplace(ms, person('drifter', 95), 150, 352)                                                     # drifter checking the cars
    mplace(ms, animal('deer', 150), 742, 352)
    mplace(ms, animal('dog', 30), 486, 316)
    ms.save(f'{OUT}/mainstreet.png')
    for m in ('day', 'dusk', 'night', 'rain'):
        grade(ms, m).save(f'{OUT}/ms_{m}.png')
    wildlife().save(f'{OUT}/wildlife.png')
    import json; json.dump(names, open(f'{OUT}/tiles.json', 'w'))
    print('ok')
