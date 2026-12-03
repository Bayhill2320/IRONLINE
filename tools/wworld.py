"""Willamette Valley, the 0.5 map: one script turns the approved concept into game data.
  splat.png   - ground material per 0.5 m cell (1500 x 1100 m -> 3000 x 2200); bit 7 = crisp edge (floors)
  tiles/*.webp - every material as a 576 px (6 m) seamless tile at 96 px/m; the game mixes them per pixel
  world.json  - buildings (rooms, walls, doors, windows, props, floors), colliders, trees, objects, zones, extracts, squads, spawns, loot
Shapes are deliberately imperfect (user note): edges wander, fields and verges are patchy, footprints have bump-outs."""
import json, math, os, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
import wterrain as T, wplans as P
from town import fbm, vnoise, rnd, shade, hx, M, PPM, t_wood, t_lino, t_concrete_floor, t_shingle, t_roof, canopy, BAYER

OUT = '/home/claude/ironline/public/assets/willamette'; os.makedirs(f'{OUT}/tiles', exist_ok=True); os.makedirs(f'{OUT}/trees', exist_ok=True)
W, H, RES = 1500, 1100, 0.5; GW, GH = int(W / RES), int(H / RES)
TILE = 576
random.seed(11)
RECIPE = dict(sliders=dict(overgrowth=100, thickets=40, trees=100, story=100, wildlife=100, wetness=100), grid=None)
_rp = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'recipe.json')
if os.path.exists(_rp):
    import base64
    _r = json.load(open(_rp)); RECIPE['sliders'].update(_r.get('sliders', {}))
    _g = np.frombuffer(base64.b64decode(_r['grid']), np.uint8).reshape(_r['h'], _r['w'])
    RECIPE['grid'] = np.kron(_g, np.ones((int(_r['cell'] / 0.5), int(_r['cell'] / 0.5)), np.uint8))[:int(1100 / 0.5), :int(1500 / 0.5)]
    print('recipe loaded', RECIPE['sliders'])
SL = lambda k: RECIPE['sliders'][k] / 100.0
def paint(code):
    return (RECIPE['grid'] == code) if RECIPE['grid'] is not None else np.zeros((int(1100 / 0.5), int(1500 / 0.5)), bool)

# ======================================================================================================== materials
MATS = ['pasture', 'cured', 'stubble', 'plowed', 'ruts', 'mud', 'leaf', 'duff', 'bramble', 'lawn', 'orchard', 'hop', 'cobble', 'shallow', 'deep', 'gravel', 'asphalt', 'concrete',
        'f_wood', 'f_lino', 'f_carpet', 'f_tile', 'f_conc', 'f_vinyl', 'f_plank', 'f_dirt', 'vine', 'tall']
MID = {m: i for i, m in enumerate(MATS)}
FLOORMAP = dict(wood='f_wood', lino='f_lino', carpet='f_carpet', tile='f_tile', conc='f_conc', vinyl='f_vinyl', plank='f_plank', dirt='f_dirt')

def m_carpet(X, Y): return shade('#6a5a5e', X, Y, 120, 30, .25, .2)
def m_vinyl(X, Y): return shade('#8a8478', X, Y, 121, 40, .2, .08)
def m_dirtf(X, Y): return shade('#5a4a38', X, Y, 122, 24, .4, .2)
def m_wood(X, Y):
    pw = 18; row = Y // pw; plen = 192; off = (rnd(row, row * 0, 81) * plen).astype(np.int64); col = (X + off) // plen
    a = hx('#7a5a3c')[None, None, :] * (0.78 + 0.36 * rnd(row, col, 82))[..., None]
    a *= (1 + (vnoise(X * 0.15, Y * 3.0, 6, 83) - .5) * 0.25)[..., None]; a[(Y % pw) < 2] *= 0.55; a[((X + off) % plen) < 2] *= 0.6
    return a * (0.85 + 0.25 * fbm(X, Y, 80, 84))[..., None]
def m_lino(X, Y, a_='#cfc8b4', b_='#8a9a8c'):
    sq = 24; chk = ((X // sq + Y // sq) % 2) == 0
    a = np.where(chk[..., None], hx(a_)[None, None], hx(b_)[None, None]) * (0.8 + 0.3 * fbm(X, Y, 60, 91))[..., None]
    a[((X % sq) < 2) | ((Y % sq) < 2)] *= 0.82; return a
def m_tall(X, Y):
    """Tall unmown grass and weeds along fences and ditches: hides you when prone."""
    a = T.m_cured(X, Y) * 0.92; r = rnd(X // 3, Y // 3, 140) * 0.6 + fbm(X, Y, 9, 142) * 0.4; a[r > 0.66] *= 1.22; a[r < 0.3] *= 0.62
    g = fbm(X, Y, 30, 141) > 0.62; a[g] = a[g] * 0.6 + T.m_pasture(X, Y)[g] * 0.4; return a
def m_vine(X, Y):
    """Vineyard rows 2 m apart (N-S): bare strip under the vines, grass between; the vines themselves are objects."""
    u = (X % 192) / 96; a = T.m_pasture(X, Y); bare = (u < 0.5) | (u > 1.5); a[bare] = T.m_mud(X, Y)[bare] * 1.05 + 0; return a
def m_stub(X, Y):
    a = shade('#7a6744', X, Y, 18, 30, 0.35, 0.12); row = ((Y + (fbm(X, Y, 60, 23) * 10).astype(int)) % 18) < 4; stalk = row & (rnd(X // 3, Y // 6, 19) > 0.62)
    a[stalk] = a[stalk] * 0.45 + shade('#c2a868', X, Y, 20, 26, 0.3, 0.2)[stalk] * 0.55; straw = fbm(X, Y, 40, 21) > 0.72; a[straw] = a[straw] * 0.5 + hx('#cdb57a') * 0.5; return a
def m_hop(X, Y):
    u = ((X + (fbm(X, Y, 40, 41) - 0.5) * 40) % 192) / 96; a = T.m_mud(X, Y) * 1.05
    g = (u > 0.7) & (u < 1.3) & (fbm(X, Y, 30, 42) > 0.3); a[g] = T.m_pasture(X, Y)[g] * 0.9; return a
def m_orch(X, Y):
    a = T.m_pasture(X, Y); u = ((X + (fbm(X, Y, 60, 40) - 0.5) * 120) % 576) / PPM
    under = (u < 1.5) | (u > 4.5); lf = T.m_leaf(X, Y); a[under] = a[under] * 0.25 + lf[under] * 0.75; return a

FN = dict(T.MAT); FN.update(stubble=m_stub, hop=m_hop, orchard=m_orch, f_wood=m_wood, f_lino=m_lino, f_carpet=m_carpet, f_tile=lambda X, Y: m_lino(X, Y, '#d8d6cc', '#b8bcb4'),
                           f_conc=t_concrete_floor, f_vinyl=m_vinyl, f_plank=lambda X, Y: m_wood(X, Y) * .82, f_dirt=m_dirtf, vine=m_vine, tall=m_tall)
ROOFS = dict(r_tar=lambda X, Y: t_roof(X, Y, 10), r_shingle=lambda X, Y: t_shingle(X, Y, 20, '#5c4a40'), r_moss=lambda X, Y: t_shingle(X, Y, 30, '#5a5a4e'),
             r_metal=lambda X, Y: hx('#8a3a2a')[None, None] * (0.82 + 0.3 * ((X % 58) < 50) * 0.5 + 0.2 * fbm(X, Y, 120, 40))[..., None],
             r_tin=lambda X, Y: hx('#8a877e')[None, None] * (0.78 + 0.22 * ((X % 38) < 30) + 0.18 * fbm(X, Y, 90, 41))[..., None])

def seamless(fn, seed):
    """576 px tile that wraps: a 1152 px field folded with a dithered crossfade (keeps pixels crisp, no blur)."""
    S = TILE; Y, X = np.mgrid[0:2 * S, 0:2 * S]; F = np.clip(fn(X + seed * 7919, Y + seed * 3571), 0, 255)
    y, x = np.mgrid[0:S, 0:S]; tx, ty = x / S, y / S; d = BAYER[y % 4, x % 4]
    usex = d < tx; usey = d < ty                                                     # pick the source per pixel (ordered dither)
    sx = np.where(usex, x, x + S); sy = np.where(usey, y, y + S)
    return F[sy, sx].astype(np.uint8)

def bake_tiles():
    for k in MATS + list(ROOFS):
        fn = FN.get(k) or ROOFS[k]
        Image.fromarray(seamless(fn, MATS.index(k) + 1 if k in MATS else 50)).save(f'{OUT}/tiles/{k}.webp', quality=92, method=6)
    print('tiles', len(MATS) + len(ROOFS))

# ======================================================================================================== raster helpers (0.5 m grid)
splat = np.full((GH, GW), MID['pasture'], np.uint8)
def g(v): return v / RES
def mask_poly(pts, wob=2.0, cell=14, seed=0):
    """Polygon (metres) to a cell mask, with the outline pushed around by noise so no edge is ruler-straight."""
    im = Image.new('L', (GW, GH), 0); ImageDraw.Draw(im).polygon([(g(x), g(y)) for x, y in pts], fill=255)
    m = np.asarray(im) > 0
    if wob <= 0: return m
    return displace(m, wob, cell, seed)
def displace(m, wob, cell, seed):
    """Noise-warp only the box around the shape (the whole-map version was far too slow)."""
    rows, cols = np.any(m, 1), np.any(m, 0)
    if not rows.any(): return m
    pad = int(g(wob)) + 2; r0, r1 = max(0, np.argmax(rows) - pad), min(GH, GH - np.argmax(rows[::-1]) + pad)
    c0, c1 = max(0, np.argmax(cols) - pad), min(GW, GW - np.argmax(cols[::-1]) + pad)
    out = np.zeros_like(m); ys, xs = np.mgrid[r0:r1, c0:c1]
    dx = ((vnoise(xs, ys, cell, seed + 1) - .5) * 2 * g(wob)).astype(int); dy = ((vnoise(xs, ys, cell, seed + 2) - .5) * 2 * g(wob)).astype(int)
    out[r0:r1, c0:c1] = m[np.clip(ys + dy, 0, GH - 1), np.clip(xs + dx, 0, GW - 1)]; return out
def mask_line(pts, width, wob=0.6, seed=0, cell=10):
    im = Image.new('L', (GW, GH), 0); d = ImageDraw.Draw(im); r = g(width) / 2
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):                       # a disc every half metre along the line: round, smooth edges
        n = max(1, int(math.hypot(x1 - x0, y1 - y0) / 0.5))
        for k in range(n + 1):
            x, y = x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n; d.ellipse([g(x) - r, g(y) - r, g(x) + r, g(y) + r], fill=255)
    m = np.asarray(im) > 0
    return displace(m, wob, cell, seed) if wob > 0 else m
fixed = np.zeros((GH, GW), bool)
def put(m, mat, crisp=False, natural=False):
    splat[m] = MID[mat] | (0x80 if crisp else 0)
    if not natural: fixed[m] = True
def smooth(p, n=8):
    o = []
    for i in range(len(p) - 1):
        p0, p1, p2, p3 = p[max(i - 1, 0)], p[i], p[i + 1], p[min(i + 2, len(p) - 1)]
        for k in range(n):
            t = k / n; t2, t3 = t * t, t * t * t
            o.append(tuple(0.5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3) for j in (0, 1)))
    o.append(p[-1]); return o
def patches(region, mat, thr, cell, seed):
    """Organic blotches of `mat` inside `region` (noise above a threshold)."""
    ys, xs = np.mgrid[0:GH, 0:GW]; n = fbm(xs, ys, cell, seed, 3); put(region & (n > thr), mat)

# ======================================================================================================== world data containers
colliders, windows, doors, buildings, trees, objects, zones, loot, stairs_ = [], [], [], [], [], [], [], [], []
def col(m, x0, y0, x1, y1, lv=0, **kw):
    c = dict(r=[round(min(x0, x1), 3), round(min(y0, y1), 3), round(max(x0, x1), 3), round(max(y0, y1), 3)], m=m, **kw)
    if lv: c['lv'] = lv
    colliders.append(c); return c
def tree(x, y, r, kind, solid=True):
    trees.append(dict(x=round(x, 2), y=round(y, 2), r=round(r, 2), k=kind))
    if solid: tw = 0.16 if kind in ('hazel', 'vine') else 0.22 if kind != 'cottonwood' else 0.3; col('brick', x - tw, y - tw, x + tw, y + tw, tree=1)
def obj(kind, x, y, w, h, rot=0, m='car', solid=True, **kw):
    objects.append(dict(k=kind, x=round(x, 2), y=round(y, 2), w=w, h=h, rot=rot, **kw))
    if solid:
        c = math.cos(math.radians(rot)); s = abs(math.sin(math.radians(rot))); ew, eh = (w * abs(c) + h * s) / 2, (w * s + h * abs(c)) / 2
        cc = col(m, x - ew * .9, y - eh * .9, x + ew * .9, y + eh * .9)
        if kind in ('sedan', 'pickup', 'truck'): cc['vehicle'] = 1
        if kind == 'dumpster': cc['dumpster'] = 1
def zone(name, area, rect): zones.append(dict(name=name, area=area, rect=[round(v, 1) for v in rect]))

# ======================================================================================================== the land
def land():
    ys, xs = np.mgrid[0:GH, 0:GW]
    # pasture is the base; cured-grass drifts and mud patches so nothing is one flat colour
    fields = [  # (material, polygon) - same parcels as the approved layout, edges pushed around by noise
        ('stubble', [(1006, 0), (1390, 0), (1390, 300), (1340, 328), (1008, 322)]),
        ('cured', [(1008, 334), (1340, 340), (1385, 360), (1385, 505), (1150, 505), (1010, 500)]),
        ('stubble', [(820, 200), (990, 190), (1000, 470), (830, 466)]),
        ('plowed', [(500, 690), (760, 690), (760, 1100), (480, 1100)]), ('plowed', [(790, 690), (1050, 700), (1040, 990), (1000, 1100), (790, 1100)]),
        ('cured', [(1090, 560), (1385, 560), (1385, 760), (1100, 770)]), ('cured', [(470, 380), (600, 380), (620, 480), (470, 490)]),
        ('hop', [(185, 70), (330, 60), (340, 220), (195, 230)]), ('hop', [(350, 60), (480, 70), (470, 225), (355, 220)]), ('hop', [(200, 245), (345, 238), (350, 350), (215, 360)]),
        ('orchard', [(185, 640), (470, 630), (470, 800), (200, 810)]), ('orchard', [(205, 830), (470, 820), (460, 990), (230, 1000)]),
        ('vine', [(1150, 800), (1385, 790), (1385, 880), (1170, 890)]), ('vine', [(1110, 940), (1260, 970), (1240, 1060), (1100, 1040)]),
    ]
    from scipy.ndimage import binary_erosion
    for i, (mat, poly) in enumerate(fields):
        m = mask_poly(poly, 5.0, g(44), 10 + i); m = displace(m, 1.2, g(7), 40 + i); put(m, mat)
        if mat in ('stubble', 'plowed', 'cured'): patches(m, 'mud' if mat == 'plowed' else 'cured' if mat == 'stubble' else 'pasture', .74, g(30), 30 + i)   # wet hollows, regrowth
        # headland: a 2-5 m ragged strip of unmown grass inside every field edge (where the tractor turned),
        # so two fields never meet in a straight seam
        inner = binary_erosion(m, iterations=int(g(3.5))); band = m & ~displace(inner, 2.0, g(6), 80 + i)
        put(band & (fbm(xs, ys, g(5), 90 + i) > 0.3), 'tall')
    # river: deep channel, wadeable shallows, cobble margins, mud bank, bramble wall
    river = smooth([(150, -10), (120, 80), (165, 170), (200, 260), (150, 360), (110, 440), (125, 520), (175, 600), (190, 690), (140, 790), (105, 880), (140, 980), (175, 1110)])
    for wdt, mat, wob in ((104, 'bramble', 5), (72, 'mud', 3), (62, 'cobble', 2.5), (54, 'shallow', 2), (30, 'deep', 1.6)):
        put(mask_line(river, wdt, wob, wdt, g(16)), mat)
    for cx, cy, rx, ry in ((182, 255, 22, 9), (115, 450, 20, 8), (183, 690, 22, 8), (110, 880, 20, 8), (165, 175, 16, 7)):   # gravel bars (wade-in points)
        put(displace((((xs - g(cx)) / g(ry)) ** 2 + ((ys - g(cy)) / g(rx)) ** 2) < 1, 2, g(6), cx), 'cobble')
    creek = smooth([(1510, 960), (1430, 985), (1330, 1020), (1200, 1005), (1080, 1040), (1020, 1075), (990, 1110)])
    for wdt, mat in ((30, 'bramble'), (16, 'mud'), (11, 'cobble'), (8, 'shallow')): put(mask_line(creek, wdt, 1.5, wdt + 7, g(10)), mat)   # wadeable all along
    zone('Willamette River', 'riverbank', [0, 0, 230, 1100]); zone('Muddy Creek', 'creek', [980, 960, 1500, 1100])
    return river, creek

ROADS = {}
TOWN = []
def roads():
    hollis = smooth([(-10, 512), (130, 512), (300, 518), (480, 524), (600, 530), (960, 530), (1200, 532), (1385, 534), (1460, 531), (1510, 530)], 6)
    hw = smooth([(778, -10), (777, 200), (780, 430), (780, 640), (776, 800), (770, 1110)], 6)
    rail = smooth([(1060, -10), (1078, 300), (1088, 505), (1090, 700), (1070, 900), (1040, 1048), (1028, 1110)], 6)
    for line_, wdt in ((hollis, 7.4), (hw, 7.4)):
        put(mask_line(line_, wdt + 3.6, 0.9, 3, g(6)), 'gravel'); put(mask_line(line_, wdt + 1.2, 0.8, 5, g(6)), 'tall') if False else None
        put(mask_line(line_, wdt, 0.25, 7, g(4)), 'asphalt')
    put(mask_line(rail, 4.2, 0.5, 9, g(5)), 'gravel')
    for x0 in (1398, 1428): put(mask_line([(x0, -10), (x0 + 4, 1110)], 14, .6, x0, g(6)), 'gravel'); put(mask_line([(x0, -10), (x0 + 4, 1110)], 10.5, .2, x0 + 1, g(4)), 'asphalt')
    lanes = [[(1240, 532), (1250, 330), (1240, 215)], [(400, 522), (395, 404)], [(778, 120), (690, 118)], [(777, 820), (480, 815), (470, 810)],
             [(1250, 532), (1255, 760), (1262, 880)], [(776, 980), (870, 985)], [(330, 520), (330, 600), (300, 646)], [(1088, 505), (1150, 500)], [(1380, 545), (1340, 548)]]
    for i, l in enumerate(lanes):
        l = smooth([(x + random.uniform(-2, 2), y + random.uniform(-2, 2)) for x, y in l], 6) if len(l) > 2 else l
        put(mask_line(l, 4.4, 0.8, 100 + i, g(6)), 'ruts' if i % 2 else 'gravel'); ROADS[f'lane{i}'] = l
    ROADS.update(hollis=hollis, hw=hw, rail=rail)
    # rail ties and the rail bed are objects; I-5 median grass stays pasture
    for i in range(0, len(rail) - 1):
        (x0, y0), (x1, y1) = rail[i], rail[i + 1]; n = int(math.hypot(x1 - x0, y1 - y0) / 0.62)
        for k in range(n):
            t = k / max(n, 1); x, y = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t; a = math.degrees(math.atan2(y1 - y0, x1 - x0))
            objects.append(dict(k='tie', x=round(x, 2), y=round(y, 2), w=0.24, h=2.6, rot=round(a, 1)))
    zone('Hwy 99E', 'road', [765, 0, 790, 1100]); zone('Hollis Road', 'road', [0, 505, 1500, 545]); zone('I-5', 'highway', [1385, 0, 1450, 1100])

# ======================================================================================================== buildings
def flipv(fl):
    """Mirror a floor north-south (for buildings on the north side of a street, so their fronts face the street)."""
    d = fl.h; f = P.Floor(fl.name, fl.w, fl.h)
    f.rooms = [(n, x, d - y - h, w, h, m) for n, x, y, w, h, m in fl.rooms]
    f.doors = [(x, d - y if o == 'h' else d - y - l, o, l, e, b) for x, y, o, l, e, b in fl.doors]
    f.wins = [(x, d - y if o == 'h' else d - y - l, o, l, b, bd) for x, y, o, l, b, bd in fl.wins]
    f.stairs = [(x, d - y - h, w, h, lab) for x, y, w, h, lab in fl.stairs]
    f.props = [(c, x, d - y - h, w, h, lab, r) for c, x, y, w, h, lab, r in fl.props]
    f.holes = [(x, d - y - h, w, h, lab) for x, y, w, h, lab in fl.holes]
    return f

LOOTK = [('register', 'register'), ('till', 'register'), ('safe', 'safe'), ('cash', 'safe'), ('pharmacy cage', 'back_drug'), ('Rx', 'back_drug'), ('shelf', 'shelf'),
         ('rack', 'shelf'), ('parts', 'store_hw'), ('boxes', 'deposit'), ('archive', 'drawer'), ('desk', 'drawer'), ('filing', 'drawer'), ('drawer', 'drawer'), ('dresser', 'wardrobe'),
         ('wardrobe', 'wardrobe'), ('bureau', 'wardrobe'), ('trunk', 'wardrobe'), ('linen', 'wardrobe'), ('coat', 'wardrobe'), ('fridge', 'pantry'), ('pantry', 'pantry'), ('canned', 'pantry'),
         ('locker', 'military'), ('footlocker', 'military'), ('ammo', 'military'), ('fuel', 'fuel'), ('freezer', 'pantry'), ('lockbox', 'safe'), ('feed sack', 'military'),
         ('tool', 'store_hw'), ('workbench', 'store_hw'), ('cabinet', 'drawer'), ('PO boxes', 'drawer'), ('teacher', 'drawer'), ('drawer', 'drawer')]
TALL = ('shelf', 'rack', 'fridge', 'wardrobe', 'walk-in', 'boiler', 'locker', 'filing', 'freezer', 'cases', 'archive', 'tool wall', 'bales', 'furnace', 'container', 'stage')

def place(b, ox, oy, flip=False, ext='brick', roof='r_tar', name=None):
    """Put a building from wplans into the world: paint its floors, cut walls with doors and windows into colliders, props into cover and loot."""
    B = dict(id=b.id, name=name or b.name, x=round(ox, 2), y=round(oy, 2), roof=roof, floors=[])
    for lv_i, fl0 in enumerate(b.floors):
        fl = flipv(fl0) if flip else fl0
        lv = 0 if lv_i == 0 else (-1 if ('Basement' in fl.name or 'cellar' in fl.name.lower()) else 1)
        rooms = [[n, round(ox + x, 2), round(oy + y, 2), w, h, FLOORMAP.get(m, 'f_conc')] for n, x, y, w, h, m in fl.rooms]
        if lv == 0:
            for n, x, y, w, h, m in rooms:                      # exactly the cells whose centres are inside the room
                c0, c1 = math.ceil(x / RES - .5), math.floor((x + w) / RES - .5); r0, r1 = math.ceil(y / RES - .5), math.floor((y + h) / RES - .5)
                splat[max(0, r0):r1 + 1, max(0, c0):c1 + 1] = MID[m] | 0x80
        F = dict(lv=lv, name=fl.name, w=fl.w, h=fl.h, rooms=rooms, props=[], stairs=[], holes=[[round(ox + x, 2), round(oy + y, 2), w, h] for x, y, w, h, _ in fl.holes])
        # walls: every room edge, merged; door gaps and windows cut out; outer edges are the building's exterior material
        segs = {}
        def inside(px, py): return any(x <= px <= x + w and y <= py <= y + h for _, x, y, w, h, _ in fl.rooms)
        for n, x, y, w, h, m in fl.rooms:
            for (ax, ay, bx, by) in ((x, y, x + w, y), (x, y + h, x + w, y + h), (x, y, x, y + h), (x + w, y, x + w, y + h)):
                key = ('h', round(ay, 2)) if ay == by else ('v', round(ax, 2)); a0, a1 = (ax, bx) if ay == by else (ay, by)
                segs.setdefault(key, []).append((round(a0, 2), round(a1, 2)))
        cuts = {}
        for i, (x, y, o, l, e, br) in enumerate(fl.doors):
            k = (o, round(y if o == 'h' else x, 2)); cuts.setdefault(k, []).append((x if o == 'h' else y, (x if o == 'h' else y) + l, 'door', i))
        for i, (x, y, o, l, br, bd) in enumerate(fl.wins):
            k = (o, round(y if o == 'h' else x, 2)); cuts.setdefault(k, []).append((x if o == 'h' else y, (x if o == 'h' else y) + l, 'win', i, br, bd))
        t = 0.1
        for (o, c), parts in segs.items():
            parts.sort(); merged = []
            for a0, a1 in parts:
                if merged and a0 <= merged[-1][1] + 1e-6: merged[-1][1] = max(merged[-1][1], a1)
                else: merged.append([a0, a1])
            for a0, a1 in merged:
                pieces = [(a0, a1)]
                for cu in sorted(cuts.get((o, c), [])):
                    nxt = []
                    for p0, p1 in pieces:
                        if cu[1] <= p0 or cu[0] >= p1: nxt.append((p0, p1)); continue
                        if cu[0] > p0: nxt.append((p0, cu[0]))
                        if cu[1] < p1: nxt.append((cu[1], p1))
                    pieces = nxt
                for p0, p1 in pieces:
                    if p1 - p0 < 0.05: continue
                    mid = (p0 + p1) / 2
                    outer = not (inside(mid, c - .3) and inside(mid, c + .3)) if o == 'h' else not (inside(c - .3, mid) and inside(c + .3, mid))
                    m = ext if outer else 'wood'
                    if o == 'h': col(m, ox + p0, oy + c - t, ox + p1, oy + c + t, lv=lv, wall=1)
                    else: col(m, ox + c - t, oy + p0, ox + c + t, oy + p1, lv=lv, wall=1)
        for i, (x, y, o, l, e, br) in enumerate(fl.doors):
            did = f'{b.id}_{lv}_{i}'; hx_, hy_ = ox + x, oy + y
            if l > 2.2: continue                                                   # wide openings (garage, barn, bay) have no leaf
            if o == 'h': cl, op = 0, (90 if inside(x + l / 2, y + .3) else -90)
            else: cl, op = 90, (0 if inside(x + .3, y + l / 2) else 180)
            doors.append(dict(id=did, hinge=[round(hx_, 2), round(hy_, 2)], len=l, closed=cl, open=op, start='open' if random.random() < .35 else 'closed', lv=lv))
        for i, (x, y, o, l, br, bd) in enumerate(fl.wins):
            wid = len(windows); r = [ox + x, oy + y - t, ox + x + l, oy + y + t] if o == 'h' else [ox + x - t, oy + y, ox + x + t, oy + y + l]
            if bd: col('wood', *r, lv=lv, boarded=1)
            else: windows.append(dict(id=wid, r=[round(v, 2) for v in r], broken=bool(br), lv=lv)); col('glass', *r, lv=lv, win=wid)
        for x, y, w, h, lab in fl.stairs:
            st = dict(r=[round(ox + x, 2), round(oy + y, 2), round(ox + x + w, 2), round(oy + y + h, 2)], lv=lv, to=(lv - 1 if ('DOWN' in lab or 'CELLAR' in lab) else lv + 1), label=lab)
            F['stairs'].append(st); stairs_.append(dict(st, b=b.id))
        for c, x, y, w, h, lab, rd in fl.props:
            px, py = ox + x, oy + y; F['props'].append([c, round(px, 2), round(py, 2), w, h, lab, int(rd)])
            if c in 'FXLV' and w * h > 0.12 and lab not in ('rug', 'coat hooks', 'tourniquets', 'names on the wall', 'notice', 'valley map', 'price board', 'calendar + radio', 'skillet'):
                tall = any(k in lab for k in TALL)
                if c == 'V': col('car', px, py, px + w, py + h, lv=lv)
                elif 'helipad' not in lab and 'tent' not in lab: col('wood' if tall else 'low', px + .04, py + .04, px + w - .04, py + h - .04, lv=lv, prop=1)
            if c == 'L':
                kind = next((k for key, k in LOOTK if key in lab), 'drawer')
                loot.append(dict(name=(lab or 'container').capitalize(), kind=kind, x=round(px + w / 2, 2), y=round(py + h / 2, 2), lv=lv, b=b.id))
        B['floors'].append(F)
    g0 = B['floors'][0]; xs = [r[1] for r in g0['rooms']] + [r[1] + r[3] for r in g0['rooms']]; ys = [r[2] for r in g0['rooms']] + [r[2] + r[4] for r in g0['rooms']]
    B['bounds'] = [round(min(xs), 2), round(min(ys), 2), round(max(xs), 2), round(max(ys), 2)]
    buildings.append(B); zone(B['name'], 'building', B['bounds']); return B

HOUSE_ROOF = ['r_shingle', 'r_moss', 'r_shingle', 'r_tin']
def town():
    """Marlow from the approved round-2 town plan (origin at the plan's top-left)."""
    OX, OY = 600, 430
    town_m = mask_poly([(OX - 10, OY - 8), (OX + 370, OY - 8), (OX + 370, OY + 216), (OX - 10, OY + 216)], 6, g(30), 5)
    TOWN.append((OX - 10, OY - 8, OX + 370, OY + 216))
    put(mask_poly([(OX - 6, OY + 92 - 1.5), (OX + 366, OY + 92 - 1.5), (OX + 366, OY + 92 + 2.6), (OX - 6, OY + 92 + 2.6)], .3, g(6), 1), 'concrete')       # Main St sidewalks
    put(mask_poly([(OX - 6, OY + 105.4), (OX + 366, OY + 105.4), (OX + 366, OY + 109.5), (OX - 6, OY + 109.5)], .3, g(6), 2), 'concrete')
    for y in (36, 168): put(mask_line([(OX - 8, OY + y), (OX + 368, OY + y)], 7, .3, y, g(5)), 'asphalt')                                              # Oak St, Mill St
    for x in (70, 250): put(mask_line([(OX + x, OY - 4), (OX + x, OY + 214)], 7, .3, x, g(5)), 'asphalt')                                              # 1st, 3rd Ave
    for y in (61, 140): put(mask_line([(OX - 4, OY + y), (OX + 364, OY + y)], 3.6, .7, y + 1, g(6)), 'gravel')                                           # alleys
    north = [('hardware', 4), ('laundro', 22), ('diner', 40), ('tavern', 80), ('bank', 98), ('sheriff', 120), ('grange', 192), ('insure', 222)]
    south = [('post', 4), ('pawn', 20), ('feed', 36), ('coffee', 80), ('pharmacy', 92), ('clinic', 112), ('church', 192), ('fire', 214), ('school', 262)]
    for bid, x in north:
        b = P.BY[bid]; place(b, OX + x, OY + 91 - b.floors[0].h, flip=True, roof='r_tar')
    for bid, x in south:
        b = P.BY[bid]; place(b, OX + x, OY + 109, roof='r_tar' if bid != 'church' else 'r_shingle')
    plans = ['ranch', 'craftsman', 'bungalow']; n = 0
    for i, x in enumerate((6, 26, 46, 82, 104, 126, 148, 192, 214, 262, 286, 310, 334)):
        pl = plans[i % 3]; b, _ = P.house(f'h{n}', '', pl, ['Someone\'s house on Oak Street.']); P.B.remove(b)
        yard(OX + x - 2, OY + 6, b.floors[0].w + 4, 24, n)
        jit = random.uniform(-1.2, 1.2); place(b, OX + x + jit, OY + 29 - b.floors[0].h - random.uniform(0, 2), flip=True, ext='wood', roof=HOUSE_ROOF[n % 4], name=f'{random.randint(100, 980)} Oak St'); n += 1
    for i, x in enumerate((84, 106, 128, 150, 192, 214, 236, 262, 286, 310, 334)):
        pl = plans[(i + 1) % 3]; b, _ = P.house(f'h{n}', '', pl, ['Someone\'s house on Mill Street.']); P.B.remove(b)
        yard(OX + x - 2, OY + 174, b.floors[0].w + 4, 26, n)
        place(b, OX + x + random.uniform(-1.2, 1.2), OY + 175 + random.uniform(0, 2), ext='wood', roof=HOUSE_ROOF[n % 4], name=f'{random.randint(100, 980)} Mill St'); n += 1
    # park with a gazebo, lumber yard, checkpoint, APC, burned car, parked cars, street maples
    put(displace((((np.mgrid[0:GH, 0:GW][1] - g(OX + 40)) ** 2 + (np.mgrid[0:GH, 0:GW][0] - g(OY + 150)) ** 2) < g(14) ** 2), 1, g(5), 9), 'lawn')
    obj('gazebo', OX + 40, OY + 150, 5, 5, m='low'); zone('Marlow Park', 'park', [OX + 26, OY + 136, OX + 54, OY + 164])
    put(mask_poly([(OX + 262, OY + 66), (OX + 352, OY + 66), (OX + 352, OY + 90), (OX + 262, OY + 90)], 1.2, g(8), 3), 'gravel')
    for i in range(6):
        for r in range(2): obj('lumber', OX + 271 + i * 14 + random.uniform(-1, 1), OY + 72 + r * 10, 10, 4, random.uniform(-4, 4), m='wood')
    zone('Marlow Lumber', 'yard', [OX + 262, OY + 66, OX + 352, OY + 90])
    for k in range(9): a = math.pi * k / 8; obj('sandbag', OX + 180 + math.cos(a) * 8, OY + 96 - math.sin(a) * 8 + 4, 1.6, .7, -math.degrees(a) + 90, m='low')
    obj('apc', OX + 153, OY + 97.5, 7, 3, -12, m='car'); obj('burned', OX + 104, OY + 104, 4.6, 1.8, 3, m='car')
    for x in (12, 58, 132, 206, 238, 300, 330):
        if random.random() < .7: obj('sedan', OX + x + random.uniform(-2, 2), OY + (104.6 if random.random() < .5 else 95.4), 4.6, 1.8, random.uniform(-6, 6))
    for x in range(8, 356, 22): tree(OX + x + random.uniform(-3, 3), OY + 112.5 + random.uniform(-.4, .4), random.uniform(2.6, 3.4), 'maple')
    for x in range(14, 356, 26): tree(OX + x + random.uniform(-3, 3), OY + 41 + random.uniform(-.5, .5), random.uniform(2.4, 3.2), 'maple')
    for x in range(10, 356, 26): tree(OX + x + random.uniform(-3, 3), OY + 163 + random.uniform(-.5, .5), random.uniform(2.4, 3.2), 'maple')
    for x in (30, 64, 90, 160, 214, 244): obj('dumpster', OX + x, OY + 63.5, 1.9, 1.1, 0, m='car')
    zone('Marlow, Main Street', 'town', [OX, OY + 84, OX + 360, OY + 116]); zone('Oak Street', 'town', [OX, OY, OX + 360, OY + 60]); zone('Mill Street', 'town', [OX, OY + 140, OX + 360, OY + 210])

def yard(x, y, w, h, seed):
    m = mask_poly([(x, y), (x + w, y), (x + w, y + h), (x, y + h)], .8, g(6), 400 + seed); put(m, 'lawn'); patches(m, 'leaf', .62, g(8), 410 + seed)
    for (ax, ay, bx, by) in ((x, y, x + w, y), (x, y + h, x + w, y + h), (x, y, x, y + h), (x + w, y, x + w, y + h)):
        if random.random() < .65: fence(ax, ay, bx, by, 'picket' if random.random() < .5 else 'chain', gap=.5)
    if random.random() < .5: tree(x + random.uniform(2, w - 2), y + random.uniform(2, h - 2), random.uniform(2.6, 3.6), 'maple' if random.random() < .7 else 'fir')
    if random.random() < .4: obj('sedan' if random.random() < .6 else 'pickup', x + w + 2, y + h / 2, 1.8, 4.6, random.uniform(-5, 5))

def fence(ax, ay, bx, by, kind, gap=0.0):
    L = math.hypot(bx - ax, by - ay); n = max(1, int(L / 2.4)); objects.append(dict(k='fence_' + kind, x=ax, y=ay, x2=bx, y2=by, w=0, h=0, rot=0))
    if kind == 'board': col('wood', min(ax, bx) - .05, min(ay, by) - .05, max(ax, bx) + .05, max(ay, by) + .05, fence=1)
    elif kind in ('picket', 'chain', 'wire'):
        g0 = random.uniform(.2, .7) if gap else -1
        for (s0, s1) in ((0, g0 - .06), (g0 + .06, 1)) if gap else ((0, 1),):
            if s1 <= s0: continue
            x0, y0, x1, y1 = ax + (bx - ax) * s0, ay + (by - ay) * s0, ax + (bx - ax) * s1, ay + (by - ay) * s1
            col('low', min(x0, x1) - .04, min(y0, y1) - .04, max(x0, x1) + .04, max(y0, y1) + .04, fence=1)

def rural():
    put(mask_poly([(1180, 124), (1308, 122), (1310, 222), (1184, 226)], 5, g(16), 76), 'pasture'); patches(mask_poly([(1180, 124), (1308, 122), (1310, 222), (1184, 226)], 5, g(16), 76), 'cured', .6, g(10), 75)
    put(mask_poly([(1214, 160), (1262, 158), (1266, 182), (1218, 186)], 2.5, g(10), 77), 'gravel'); patches(mask_poly([(1186, 130), (1300, 128), (1304, 214), (1190, 218)], 3, g(10), 78), 'mud', .6, g(8), 79)
    D = place(P.BY['dahl'], 1244, 178, ext='wood', roof='r_shingle'); place(P.BY['dahlbarn'], 1196, 140, ext='wood', roof='r_metal'); obj('silo', 1192, 172, 6, 6, m='brick'); obj('shed', 1262, 146, 14, 9, m='wood')
    obj('clothesline', 1270, 200, 6, .2, solid=False); obj('haybale', 1222, 205, 1.6, 1.6, m='low'); obj('haybale', 1226, 207, 1.6, 1.6, m='low'); obj('tractor', 1290, 160, 2.4, 4, 20)
    zone('Dahl farm', 'farm', [1180, 120, 1310, 220])
    place(P.BY['elevator'], 1100, 478, ext='brick', roof='r_tin')
    for i in range(4): obj('bin', 1103 + i * 6.5 + 3, 470, 6, 6, m='brick')
    obj('railcar', 1088, 490, 3, 15, m='car'); obj('railcar', 1088, 508, 3, 15, m='car'); zone('Grain elevator', 'industrial', [1085, 455, 1160, 500])
    place(P.BY['kiln'], 372, 384, ext='wood', roof='r_shingle'); obj('trailer', 220, 370, 12, 3.4, 3, m='wood'); obj('trailer', 236, 372, 12, 3.4, -2, m='wood')
    zone('Hop kiln', 'industrial', [360, 370, 400, 405])
    # FOB: HESCO walls with a gate, two towers; inside from wplans
    fx, fy = 640, 80; place(P.BY['fob'], fx, fy, ext='brick', roof='none')
    for (ax, ay, bx, by) in ((fx - 2, fy - 2, fx + 42, fy - 2), (fx - 2, fy + 30, fx + 18, fy + 30), (fx + 26, fy + 30, fx + 42, fy + 30), (fx - 2, fy - 2, fx - 2, fy + 30), (fx + 42, fy - 2, fx + 42, fy + 30)):
        L = math.hypot(bx - ax, by - ay); n = int(L / 1.2)
        for k in range(n): x = ax + (bx - ax) * (k + .5) / n; y = ay + (by - ay) * (k + .5) / n; obj('hesco', x, y, 1.2, 1.2, m='brick')
    zone('Old Coalition FOB', 'military', [fx - 4, fy - 4, fx + 44, fy + 32])
    place(P.BY['winery'], 1236, 896, ext='wood', roof='r_tin'); zone('Kestrel Hill winery', 'farm', [1230, 890, 1270, 915])
    place(P.BY['gas'], 1338, 545, ext='brick', roof='r_tar'); obj('canopy_gas', 1350, 565, 12, 6, solid=False)
    for x in (1344, 1356): obj('pump', x, 565, .8, 1.4, m='car')
    zone('Marlow 76', 'shop', [1330, 540, 1370, 575])
    for bid, (x, y) in (('pruitt', (292, 646)), ('orchardhouse', (478, 836)), ('vogel', (1176, 1056))):
        b = P.BY[bid]; yard(x - 3, y - 3, b.floors[0].w + 6, b.floors[0].h + 9, len(bid) * 7); place(b, x, y, ext='wood', roof='r_moss')
    obj('shed', 502, 840, 22, 14, m='wood')
    # covered bridge, rail bridge, convoy wreck, roadblock, overpass
    obj('covered_bridge', 134, 513, 92, 5.4, 0, solid=False); col('wood', 88, 510.2, 180, 510.6); col('wood', 88, 515.4, 180, 515.8)
    splat[int(510.6 / RES):int(515.6 / RES), int(86 / RES):int(182 / RES)] = MID['f_plank'] | 0x80; zone('Hollis covered bridge', 'bridge', [86, 505, 182, 520])
    obj('rail_bridge', 1042, 1046, 34, 5, -20, solid=False); zone('Rail bridge', 'bridge', [1020, 1030, 1065, 1060])
    for i, (y, r) in enumerate(((228, 5), (246, -8), (266, 22), (285, -3), (304, 40))): obj('wreck_truck' if i % 2 else 'wreck_apc', 776 + random.uniform(-3, 3), y, 3, 8, r, m='car')
    zone('Hwy 99E convoy wreck', 'road', [760, 215, 795, 315])
    for x in (762, 770, 778, 786): obj('jersey', x, 1062, 3, .7, random.uniform(-6, 6), m='brick')
    obj('booth', 794, 1052, 2.4, 2, m='wood'); zone('South roadblock', 'checkpoint', [750, 1040, 800, 1100])
    obj('overpass', 1422, 532, 70, 12, 0, solid=False); zone('I-5 overpass', 'highway', [1385, 515, 1460, 550])
    for (x, y, r) in ((1404, 300, -2), (1432, 640, 178), (1407, 820, 3)): obj('sedan', x, y, 1.8, 4.6, r)

def plants(river, creek):
    ys, xs = np.mgrid[0:GH, 0:GW]
    # hedgerows and fir windbreaks along field edges (sight-blocking foliage), with gaps
    hedges = [[(185, 60), (480, 60)], [(480, 60), (480, 370)], [(340, 230), (480, 232)], [(500, 680), (1050, 690)], [(770, 690), (770, 1100)], [(1000, 0), (1010, 500)],
              [(1010, 325), (1390, 335)], [(820, 190), (995, 185)], [(1090, 770), (1385, 770)], [(470, 620), (470, 1000)], [(185, 620), (470, 618)], [(1150, 785), (1390, 785)], [(600, 380), (600, 170)]]
    for hi, h in enumerate(hedges):
        (ax, ay), (bx, by) = h; L = math.hypot(bx - ax, by - ay); n = int(L / 3.2)
        put(mask_line(h, 5, 1.4, 500 + hi, g(6)), 'duff')
        for k in range(n):
            t = (k + random.uniform(-.3, .3)) / n; x, y = ax + (bx - ax) * t + random.uniform(-1.2, 1.2), ay + (by - ay) * t + random.uniform(-1.2, 1.2)
            if random.random() < .08: continue                                                                     # gaps to slip through
            kind = 'fir' if random.random() < .6 else ('oak' if random.random() < .5 else 'maple'); r = random.uniform(2.6, 3.8) if kind != 'oak' else random.uniform(3.5, 5)
            tree(x, y, r, kind)
            if random.random() < .7: col('foliage', x - r * .55, y - r * .55, x + r * .55, y + r * .55, hedge=1)
    # orchards: hazelnut rows 6 m apart, trees every 4.5 m, a few missing and a few dead
    for (x0, y0, x1, y1) in ((190, 640, 468, 805), (210, 832, 462, 995)):
        for x in np.arange(x0 + 3, x1 - 2, 6):
            for y in np.arange(y0 + 2, y1 - 2, 4.5):
                if splat[int(g(y)), int(g(x))] & 0x7f != MID['orchard'] or random.random() < .06: continue
                tree(x + random.uniform(-.25, .25), y + random.uniform(-.25, .25), random.uniform(1.9, 2.5), 'hazel')
    # hop poles every 8 m along every other row (harvested: just poles, wire and a few hanging bines)
    for poly in ((185, 70, 335, 225), (352, 66, 476, 222), (202, 245, 346, 352)):
        for x in np.arange(poly[0] + 2, poly[2] - 2, 4.0):
            for y in np.arange(poly[1] + 3, poly[3] - 3, 8):
                if splat[int(g(y)), int(g(x))] & 0x7f == MID['hop']: objects.append(dict(k='hoppole', x=round(x, 2), y=round(y, 2), w=.3, h=.3, rot=0)); col('low', x - .14, y - .14, x + .14, y + .14)
    # vineyard rows 2 m apart: vines as low trees on wires
    for (x0, y0, x1, y1) in ((1152, 798, 1384, 888), (1102, 942, 1258, 1058)):
        for x in np.arange(x0 + 1, x1, 2.0):
            for y in np.arange(y0 + 1, y1, 1.6):
                if splat[int(g(y)), int(g(x))] & 0x7f == MID['vine']: trees.append(dict(x=round(x, 2), y=round(y, 2), r=.65, k='vine'))
    # riparian woods: cottonwood, willow, maple along both banks; oaks and fir clumps in the open
    for i in range(0, len(river), 2):
        x, y = river[i]
        for side in (-1, 1):
            for _ in range(2):
                d = random.uniform(30, 52); tx, ty = x + side * d + random.uniform(-6, 6), y + random.uniform(-8, 8)
                if 0 < tx < W and 0 < ty < H and splat[int(g(ty)), int(g(tx))] & 0x7f not in (MID['shallow'], MID['deep'], MID['cobble'], MID['asphalt']):
                    tree(tx, ty, random.uniform(3.5, 5.5), random.choice(['cottonwood', 'willow', 'maple', 'cottonwood']))
    for x, y, r in ((1180, 250, 9), (1250, 420, 7), (905, 330, 8), (560, 560, 10), (1060, 620, 8), (640, 860, 7), (900, 940, 9), (330, 520, 11), (1330, 640, 8), (1280, 930, 10), (720, 300, 8)):
        for _ in range(random.randint(1, 4)): tree(x + random.uniform(-r, r), y + random.uniform(-r, r), random.uniform(3.5, 6), random.choice(['oak', 'oak', 'maple', 'fir']))
        pass
    # drainage ditch across the seed field: tall grass and a muddy bottom you can crouch in
    ditch = [(1015, 410), (1130, 411), (1250, 413), (1385, 430)]; put(mask_line(ditch, 3.2, .8, 900, g(6)), 'tall'); put(mask_line(ditch, 1.2, .4, 901, g(4)), 'mud')
    zone('Drainage ditch', 'ditch', [1015, 405, 1385, 435])
    # tall grass along every fence line and under the hedges, bramble patches on wasteland
    patches((splat & 0x7f) == MID['pasture'], 'tall', .76, g(14), 920); patches((splat & 0x7f) == MID['cured'], 'bramble', .86, g(10), 921)

AREAS = [('Hop yards', [185, 55, 485, 365]), ('Hazelnut orchards', [185, 620, 475, 1000]), ('Grass-seed fields', [1000, 0, 1390, 505]), ('Plowed flats', [480, 690, 1050, 1100]),
         ('Kestrel Hill', [1100, 780, 1390, 1070]), ('Willamette Valley', [0, 0, 1500, 1100])]

def tactical():
    ex = [dict(name='Hollis covered bridge', kind='foot', rule='open', r=[60, 505, 92, 521]), dict(name='FOB North', kind='heli', rule='holdout', hold=120, r=[642, 82, 658, 98]),
          dict(name='South roadblock', kind='vehicle', rule='fuel', item='t_fuel', r=[752, 1068, 792, 1098]), dict(name='Rail bridge', kind='paid', rule='toll', cost=500, r=[1024, 1052, 1048, 1072]),
          dict(name='I-5 North', kind='rep', rule='closed', r=[1395, 0, 1450, 14])]
    spawns = [[40, 290], [300, 1088], [620, 12], [1488, 680], [1200, 1088], [1488, 210]]
    squads = [dict(id='FOB-A', post=[660, 100], members=[[652, 96, 90], [668, 104, 0], [660, 112, 180]], patrol=[[660, 100], [700, 140], [776, 160], [700, 140]]),
              dict(id='FOB-B', post=[680, 108], members=[[684, 92, 270], [690, 104, 0]], patrol=[[680, 108], [690, 104]]),
              dict(id='ELEV', post=[1112, 500], members=[[1112, 486, 90], [1124, 496, 180], [1140, 498, 0]], patrol=[[1112, 500], [1090, 528], [1000, 530], [1090, 528]]),
              dict(id='TOWN', post=[780, 526], members=[[776, 520, 270], [784, 522, 90], [780, 532, 180]], patrol=[[780, 526], [870, 530], [780, 526], [690, 530]]),
              dict(id='ROAD', post=[790, 1050], members=[[784, 1046, 0], [796, 1052, 270], [790, 1058, 90]], patrol=[[790, 1050], [776, 980], [776, 820], [776, 980]]),
              dict(id='OVER', post=[1418, 530], members=[[1414, 530, 180], [1424, 534, 270]], patrol=[[1418, 530], [1340, 548], [1418, 530]]),
              dict(id='PATROL', post=[776, 300], members=[[774, 300, 90], [780, 306, 90]], patrol=[[776, 160], [776, 470], [1000, 532], [1240, 340], [1240, 215], [1000, 532], [776, 470]])]
    return ex, spawns, squads

def logic():
    """Every patch of open ground gets a reason: wet low spots and stream margins go to mud, neglected edges and
    verges to tall grass and wild wheat, the rest is rough pasture; leaf litter only falls under trees; gateways
    and lane ends are trodden to mud. Only ground nobody placed on purpose is reworked."""
    from scipy.ndimage import distance_transform_edt as edt
    m = splat & 0x7f; ys, xs = np.mgrid[0:GH, 0:GW]
    water = np.isin(m, [MID['shallow'], MID['deep']]); road = np.isin(m, [MID['asphalt'], MID['gravel'], MID['concrete']])
    dW = edt(~water) * RES; dR = edt(~road) * RES
    edges = np.zeros((GH, GW), bool); im = Image.new('L', (GW, GH), 0); d = ImageDraw.Draw(im)
    for c in colliders:
        if c.get('fence') or c.get('hedge'): x0, y0, x1, y1 = c['r']; d.rectangle([g(x0), g(y0), g(x1), g(y1)], fill=255)
    dE = edt(np.asarray(im) == 0) * RES
    hollow = fbm(xs, ys, g(90), 2001, 3)
    wet = (np.clip(1 - dW / 30, 0, 1) * 0.75 + (hollow - 0.5) * 1.2 + 0.1) * SL('wetness')
    wild = 0.52 + (fbm(xs, ys, g(45), 2002, 3) - 0.5) * 1.0 + np.clip(1 - dE / 6, 0, 1) * 0.35 + ((dR > 1.5) & (dR < 6)) * 0.3
    for (x0, y0, x1, y1) in TOWN:                       # tidier toward the middle of town, fading out over ~40 m (no straight edge)
        dx = np.maximum(np.maximum(g(x0) - xs, xs - g(x1)), 0); dy = np.maximum(np.maximum(g(y0) - ys, ys - g(y1)), 0)
        wild -= 0.3 * np.clip(1 - np.hypot(dx, dy) * RES / 40, 0, 1)
    wild = (wild - 0.42) * SL('overgrowth') + 0.42 + paint(1) * 0.35 - paint(2) * 0.45
    wild[paint(3)] = 0
    nat = ~fixed & ((splat & 0x80) == 0)
    out = np.full((GH, GW), MID['pasture'], np.uint8)
    out[wild > 0.56] = MID['cured']; out[wild > 0.7] = MID['tall']
    out[(wet > 0.8) & (wild < 0.9)] = MID['mud']
    splat[nat] = out[nat]
    # trodden gateways at the ends of farm lanes and around buildings' back doors
    for k, l in ROADS.items():
        if not k.startswith('lane'): continue
        for (x, y) in (l[0], l[-1]):
            r_ = 3.0; blob = ((xs - g(x)) ** 2 + (ys - g(y)) ** 2) < g(r_) ** 2
            blob = displace(blob, 1.2, g(4), int(x + y)); splat[blob & nat] = MID['mud']
    # leaf litter falls under each crown, drifting a little downwind (east-southeast)
    im = Image.new('L', (GW, GH), 0); d = ImageDraw.Draw(im)
    for t in trees:
        if t['k'] in ('vine', 'hazel'): continue
        cx, cy, r_ = t['x'] + 0.5, t['y'] + 0.3, t['r'] * 0.7; d.ellipse([g(cx - r_), g(cy - r_), g(cx + r_), g(cy + r_)], fill=255)
    leaf = displace(np.asarray(im) > 0, 1.0, g(3), 2003) & (fbm(xs, ys, g(4), 2004) > 0.48)
    lawnish = np.isin(splat & 0x7f, [MID['lawn'], MID['pasture'], MID['cured'], MID['tall']]) & ((splat & 0x80) == 0)
    splat[leaf & (nat | lawnish)] = MID['leaf']
    print('logic pass: wet', round(float((out == MID['mud']).mean()), 3), 'wild', round(float((out >= MID['cured']).mean()), 3))

PLANT_KINDS = ['bush', 'bramble', 'fern', 'weeds', 'sapling', 'snag', 'grass', 'wheat']
plants_ = []
def wild():
    """Overgrowth: a 'neglect' value per 0.5 m cell (high along banks, fences, ditches, empty lots, yards, the FOB wall, the rail line;
    zero on roads, floors, water and cultivated rows), then plants scattered by it. Densest where it's highest."""
    m = splat & 0x7f; ys, xs = np.mgrid[0:GH, 0:GW]
    base = fbm(xs, ys, g(40), 1001, 3)
    near = np.zeros((GH, GW), np.float32)
    for k, w_ in (('bramble', 1.0), ('mud', .55), ('cobble', .35), ('tall', .7), ('duff', .6), ('leaf', .45), ('lawn', .35), ('cured', .3), ('pasture', .18), ('gravel', .12)):
        near[m == MID[k]] = w_
    # anything next to a fence, hedge, wall or the rail bed gets overgrown edges
    edge = np.zeros((GH, GW), np.uint8); im = Image.new('L', (GW, GH), 0); d = ImageDraw.Draw(im)
    for c in colliders:
        if c.get('fence') or c.get('hedge') or (c.get('wall') and not c.get('lv')):
            x0, y0, x1, y1 = c['r']; d.rectangle([g(x0) - 4, g(y0) - 4, g(x1) + 4, g(y1) + 4], fill=255)
    for o in objects:
        if o['k'] in ('hesco', 'tie', 'jersey', 'dumpster', 'wreck_truck', 'wreck_apc', 'burned', 'shed', 'trailer'): d.ellipse([g(o['x']) - 6, g(o['y']) - 6, g(o['x']) + 6, g(o['y']) + 6], fill=255)
    edge = np.asarray(im.filter(ImageFilter.GaussianBlur(3))) / 255.0
    W_ = np.clip(near * (0.55 + base) + edge * 0.6 * near.clip(0.15, 1) / 0.6, 0, 1.4)
    no = np.isin(m, [MID[k] for k in ('asphalt', 'concrete', 'deep', 'shallow', 'plowed', 'hop', 'vine', 'stubble', 'ruts')]) | ((splat & 0x80) > 0)
    W_[no] = 0
    # the logic pass decided where the land went wild: tall grass and wild wheat ground grow clumps everywhere on them
    W_ = W_ + (m == MID['tall']) * 0.45 + (m == MID['cured']) * 0.25 + (m == MID['pasture']) * 0.14   # even rough pasture has the odd clump
    W_ = (W_ * (0.5 + 0.5 * SL('overgrowth'))) + paint(1) * 0.3 - paint(2) * 0.4; W_[paint(3)] = 0; W_[no] = 0
    rng = np.random.default_rng(77); n = 0
    cand = np.argwhere(W_ > 0.42)
    pick = cand[rng.random(len(cand)) < (W_[cand[:, 0], cand[:, 1]] - 0.42) * 0.16]
    th, tr_ = 0.3 * SL('thickets'), SL('trees')
    for cy, cx in pick:
        x, y = (cx + rng.random()) * RES, (cy + rng.random()) * RES; w = W_[cy, cx]; mat = MATS[m[cy, cx]]
        r = rng.random()
        # mostly things you walk straight through (grass, wild wheat, weeds, ferns, light bushes); thickets are the exception
        if (mat == 'bramble' and r < 0.6) or (w > 1.05 and r < th * 0.5): k, rad = 'bramble', rng.uniform(1.0, 2.0)
        elif r < .34: k, rad = 'grass', rng.uniform(0.45, 0.9)
        elif r < .52: k, rad = 'wheat', rng.uniform(0.45, 0.85)
        elif r < .66: k, rad = 'bush', rng.uniform(0.6, 1.2)
        elif r < .78: k, rad = 'weeds', rng.uniform(0.35, 0.7)
        elif r < .88: k, rad = 'fern', rng.uniform(0.35, 0.6)
        elif r < .88 + 0.1 * tr_: k, rad = 'sapling', rng.uniform(0.9, 1.6)
        else: k, rad = 'snag', rng.uniform(0.25, 0.4)
        plants_.append([PLANT_KINDS.index(k), round(x * 10), round(y * 10), round(rad * 10)]); n += 1
        if k == 'snag': col('wood', x - .12, y - .12, x + .12, y + .12, tree=1)
        if k == 'sapling' and rad > 1.3: col('brick', x - .07, y - .07, x + .07, y + .07, tree=1)
    # extra trees where it's wildest, so overgrown corners have some height to them
    for cy, cx in cand[rng.random(len(cand)) < (W_[cand[:, 0], cand[:, 1]] - 0.8).clip(0) * 0.004 * tr_]:
        x, y = (cx + .5) * RES, (cy + .5) * RES; tree(x, y, rng.uniform(2.8, 5), rng.choice(['maple', 'oak', 'fir', 'cottonwood', 'willow']))
    print('plants', n)

STORY = ['car', 'camp', 'blind', 'grave', 'drone', 'bales', 'pen', 'mailbox', 'bag', 'foxholes', 'sign', 'tractor', 'pivot', 'pole']
def micro():
    """Small story spots across open land, about one every 40-60 m, each placed where it makes sense; about 1 in 4 holds loot."""
    from scipy.ndimage import distance_transform_edt as edt
    m = splat & 0x7f; rng = np.random.default_rng(91)
    road = np.isin(m, [MID['asphalt'], MID['gravel'], MID['ruts']]); dR = edt(~road) * RES
    bad = np.isin(m, [MID[k] for k in ('asphalt', 'concrete', 'deep', 'shallow', 'cobble', 'hop', 'vine')]) | ((splat & 0x80) > 0)
    occ = Image.new('L', (GW, GH), 0); od = ImageDraw.Draw(occ)
    for c in colliders: x0, y0, x1, y1 = c['r']; od.rectangle([g(x0) - 2, g(y0) - 2, g(x1) + 2, g(y1) + 2], fill=255)
    bad |= np.asarray(occ) > 0; bad |= paint(3)
    for (x0, y0, x1, y1) in TOWN: bad[int(g(y0)):int(g(y1)), int(g(x0)):int(g(x1))] = True
    spacing = 50 / max(0.3, SL('story')) ** 0.5; placed = []; n = 0
    for gy in np.arange(10, H - 10, spacing * 0.8):
        for gx in np.arange(10, W - 10, spacing * 0.8):
            x, y = gx + rng.uniform(-spacing * .4, spacing * .4), gy + rng.uniform(-spacing * .4, spacing * .4)
            cx, cy = int(g(x)), int(g(y))
            if not (0 <= cx < GW and 0 <= cy < GH) or bad[cy, cx]: continue
            boost = 3 if paint(4)[cy, cx] else 1
            if rng.random() > 0.55 * boost: continue
            dr = dR[cy, cx]; mat = MATS[m[cy, cx]]
            if dr < 6: kind = rng.choice(['car', 'car', 'mailbox', 'sign', 'bag'])
            elif mat in ('duff', 'leaf', 'bramble'): kind = rng.choice(['blind', 'camp', 'grave'])
            elif mat in ('plowed', 'stubble'): kind = rng.choice(['bales', 'pivot', 'tractor', 'drone', 'foxholes'])
            elif mat == 'orchard': kind = rng.choice(['camp', 'bag', 'grave', 'bales'])
            else: kind = rng.choice(['camp', 'grave', 'drone', 'bales', 'pen', 'foxholes', 'tractor', 'bag', 'car'])
            spot(kind, x, y, rng); n += 1
    # two power-line corridors along the main roads, a pole every 35 m, some leaning
    for k in ('hollis', 'hw'):
        line_ = ROADS[k]; acc = 0
        for (x0, y0), (x1, y1) in zip(line_, line_[1:]):
            L = math.hypot(x1 - x0, y1 - y0); acc += L
            if acc >= 35:
                acc = 0; nx, ny = -(y1 - y0) / L, (x1 - x0) / L; px, py = x1 + nx * 7, y1 + ny * 7
                if 0 < px < W and 0 < py < H and not bad[int(g(py)), int(g(px))]:
                    objects.append(dict(k='pole', x=round(px, 2), y=round(py, 2), w=.3, h=.3, rot=round(float(rng.uniform(-12, 12)), 1))); col('wood', px - .14, py - .14, px + .14, py + .14)
    print('story spots', n)

def spot(kind, x, y, rng):
    a = float(rng.uniform(0, 360)); L = lambda name, k2, ox=0, oy=0: loot.append(dict(name=name, kind=k2, x=round(x + ox, 2), y=round(y + oy, 2), lv=0, b='story'))
    lootit = rng.random() < 0.25 * (1.4 if kind in ('camp', 'drone', 'grave', 'bag', 'blind') else 1)
    if kind == 'car':
        obj(rng.choice(['sedan', 'pickup', 'burned']), x, y, 1.8, 4.6, a)
        if lootit: L('Car trunk', 'trunk')
    elif kind == 'camp':
        obj('firering', x, y, 1.0, 1.0, 0, solid=False); obj('bedroll', x + 1.6, y + .4, .8, 2.0, a, solid=False); obj('tarp', x - 1.8, y - .6, 2.6, 2.2, a, solid=False)
        if lootit: L('Rucksack', 'wardrobe', 1.6, -.6)
    elif kind == 'blind':
        obj('blind', x, y, 1.6, 1.6, a, m='wood')
        if lootit: L('Ammo tin', 'military')
    elif kind == 'grave':
        obj('grave', x, y, 1.0, 2.2, a, solid=False); obj('cross', x, y - 1.4, .6, .2, 0, solid=False)
        if lootit: L('Rifle on the grave', 'military')
    elif kind == 'drone':
        obj('drone', x, y, 2.2, 1.6, a, solid=False)
        for _ in range(5): obj('debris', x + rng.uniform(-4, 4), y + rng.uniform(-4, 4), .3, .2, float(rng.uniform(0, 360)), solid=False)
        if lootit or rng.random() < .5: L('Drone wreck', 'military')
    elif kind == 'bales':
        for i in range(int(rng.integers(3, 7))): obj('haybale', x + (i % 3) * 1.7 + rng.uniform(-.2, .2), y + (i // 3) * 1.7, 1.6, 1.6, m='low')
    elif kind == 'pen':
        for (ax, ay, bx, by) in ((x - 4, y - 4, x + 4, y - 4), (x + 4, y - 4, x + 4, y + 4), (x + 4, y + 4, x - 4, y + 4), (x - 4, y + 4, x - 4, y - 4)): fence(ax, ay, bx, by, 'wire', gap=.5)
        for _ in range(3): obj('bones', x + rng.uniform(-3, 3), y + rng.uniform(-3, 3), .6, .3, float(rng.uniform(0, 360)), solid=False)
    elif kind == 'mailbox':
        for i in range(int(rng.integers(2, 5))): obj('mailbox', x + i * .5, y, .35, .25, 0, m='low')
    elif kind == 'bag':
        obj('bag', x, y, .7, .5, a, solid=False); L('Dropped bag', 'wardrobe')
    elif kind == 'foxholes':
        for i in range(3):
            fx, fy = x + math.cos(math.radians(a)) * i * 4, y + math.sin(math.radians(a)) * i * 4; obj('foxhole', fx, fy, 1.6, 1.0, a, solid=False)
            obj('sandbag', fx + math.cos(math.radians(a + 90)) * 1.1, fy + math.sin(math.radians(a + 90)) * 1.1, 1.6, .6, a, m='low')
        if lootit: L('Foxhole cache', 'military')
    elif kind == 'sign':
        obj('sign', x, y, 1.8, .2, a, m='low')
    elif kind == 'tractor':
        obj('tractor', x, y, 2.4, 4, a); obj('burnmark', x, y, 6, 6, 0, solid=False)
    elif kind == 'pivot':
        L_ = float(rng.uniform(30, 60)); objects.append(dict(k='pivot', x=round(x, 2), y=round(y, 2), w=L_, h=.5, rot=round(a, 1)))
        for i in range(0, int(L_), 12): px, py = x + math.cos(math.radians(a)) * i, y + math.sin(math.radians(a)) * i; col('low', px - .3, py - .3, px + .3, py + .3)
    elif kind == 'pole':
        pass

def plant_sprites():
    """A few top-down plant sprites at 96 px/m, reused everywhere (scaled and rotated per plant)."""
    def blob(R_, seed, cols, lobes=6, rough=.25, holes=0.0, berries=None, spikes=False):
        S_ = 2 * R_ + 8; Y, X = np.mgrid[0:S_, 0:S_]; cx = cy = S_ / 2; ang = np.arctan2(Y - cy, X - cx); dist = np.hypot(X - cx, Y - cy)
        edge = R_ * (0.8 + 0.14 * np.sin(ang * lobes + seed) + (0.25 * np.abs(np.sin(ang * 13 + seed)) if spikes else 0)) + (vnoise(X, Y, 9, seed) - .5) * R_ * rough
        msk = dist < edge
        if holes: msk &= fbm(X, Y, 10, seed + 5, 2) > holes
        cl = fbm(X + seed * 300, Y, 12, seed, 3); t = np.clip((cl - .3) * 1.6, 0, 1)
        c = hx(cols[0])[None, None] * (1 - t[..., None]) + hx(cols[1])[None, None] * t[..., None]
        if len(cols) > 2: tt = (rnd(X // 4, Y // 4, seed) > .82) & msk; c[tt] = hx(cols[2])
        c = c * (0.7 + 0.5 * cl - 0.18 * ((X - cx) + (Y - cy)) / R_)[..., None]
        if berries: b = (rnd(X // 5, Y // 5, seed + 9) > .985) & msk; c[b] = hx(berries)
        a = np.zeros((S_, S_, 4), np.uint8); a[..., :3] = np.clip(c, 0, 255); a[..., 3] = np.where(msk, 255, 0); return Image.fromarray(a)
    def fronds(R_, seed, col_):
        S_ = 2 * R_ + 8; im = Image.new('RGBA', (S_, S_), (0, 0, 0, 0)); d = ImageDraw.Draw(im); r = np.random.default_rng(seed); c0 = S_ / 2
        for i in range(9):
            a = i / 9 * 6.28 + r.uniform(-.2, .2); L = R_ * r.uniform(.7, 1.0)
            for k in range(14):
                t = k / 14; x, y = c0 + math.cos(a) * L * t, c0 + math.sin(a) * L * t; w = (1 - t) * 9 + 2
                cc = tuple(int(v * r.uniform(.8, 1.15)) for v in hx(col_)) + (255,)
                d.ellipse([x - w, y - w * .6, x + w, y + w * .6], fill=cc)
        return im
    def weeds(R_, seed):
        S_ = 2 * R_ + 8; im = Image.new('RGBA', (S_, S_), (0, 0, 0, 0)); d = ImageDraw.Draw(im); r = np.random.default_rng(seed); c0 = S_ / 2
        for _ in range(70):
            a = r.uniform(0, 6.28); L = R_ * r.uniform(.3, 1.0); x, y = c0 + math.cos(a) * L, c0 + math.sin(a) * L
            col_ = [(176, 152, 88), (120, 130, 70), (196, 176, 110), (150, 120, 70)][r.integers(0, 4)]
            d.line([c0 + math.cos(a) * L * .2, c0 + math.sin(a) * L * .2, x, y], fill=col_ + (255,), width=3)
            if r.random() < .25: d.ellipse([x - 5, y - 5, x + 5, y + 5], fill=(214, 196, 140, 255))
        return im
    def tuft(R_, seed, cols_, heads=False):
        """A clump of tall grass or wild wheat seen from above: blades fanning out from a dense centre."""
        S_ = 2 * R_ + 8; im = Image.new('RGBA', (S_, S_), (0, 0, 0, 0)); d = ImageDraw.Draw(im); r = np.random.default_rng(seed); c0 = S_ / 2
        for _ in range(260):
            a = r.uniform(0, 6.28); L = R_ * (r.random() ** 0.6) * .92; x, y = c0 + math.cos(a) * L, c0 + math.sin(a) * L
            b = r.uniform(0, 6.28); bl = r.uniform(8, 20); col_ = cols_[r.integers(0, len(cols_))]
            d.line([x, y, x + math.cos(b) * bl, y + math.sin(b) * bl], fill=col_ + (255,), width=int(r.integers(2, 4)))
            if heads and r.random() < .18: d.ellipse([x - 3, y - 5, x + 3, y + 5], fill=(214, 194, 132, 255))
        return im
    def snag(seed):
        S_ = M(1.4); im = Image.new('RGBA', (S_, S_), (0, 0, 0, 0)); d = ImageDraw.Draw(im); r = np.random.default_rng(seed); c0 = S_ / 2
        for _ in range(5): a = r.uniform(0, 6.28); L = r.uniform(30, 60); d.line([c0, c0, c0 + math.cos(a) * L, c0 + math.sin(a) * L], fill=(86, 72, 58, 255), width=6)
        d.ellipse([c0 - 14, c0 - 14, c0 + 14, c0 + 14], fill=(96, 80, 64, 255), outline=(50, 40, 30, 255), width=3); return im
    os.makedirs(f'{OUT}/plants', exist_ok=True); n = {}
    sets = dict(bush=[blob(M(1.0), s_, ['#3e5230', '#6a7a3a', '#a85a28'], 6, .3) for s_ in (1, 2, 3)],
                bramble=[blob(M(1.6), s_, ['#2c3a24', '#4a5a30', '#7a3a24'], 8, .45, holes=.28, berries='#2a1830') for s_ in (4, 5, 6)],
                fern=[fronds(M(0.55), s_, c_) for s_, c_ in ((7, '#4a6a34'), (8, '#8a7a3a'), (9, '#5a7038'))],
                weeds=[weeds(M(0.6), s_) for s_ in (10, 11, 12)],
                sapling=[canopy(1.2, 200 + s_, 'maple') for s_ in (1, 2)],
                grass=[tuft(M(0.8), s_, ((110, 130, 64), (140, 150, 76), (90, 110, 56), (170, 160, 90))) for s_ in (21, 22, 23)],
                wheat=[tuft(M(0.75), s_, ((196, 170, 96), (214, 190, 120), (170, 146, 80), (150, 140, 76)), heads=True) for s_ in (24, 25, 26)],
                snag=[snag(13)])
    for k, ims in sets.items():
        for i, im in enumerate(ims): im.save(f'{OUT}/plants/{k}_{i}.png', optimize=True)
        n[k] = len(ims)
    return n

def canopies():
    rng = np.random.default_rng(4)
    for kind, r, n in (('maple', 3.0, 3), ('oak', 4.2, 3), ('cottonwood', 4.6, 2), ('willow', 4.0, 2), ('hazel', 2.2, 3), ('fir', 3.0, 3), ('vine', .7, 2)):
        for i in range(n):
            if kind == 'fir': im = fir(r, i)
            elif kind == 'vine': im = vine(i)
            else: im = canopy(r, 100 + i * 13 + hash(kind) % 97, 'maple' if kind in ('maple', 'oak') else 'hazel')
            if kind == 'willow': im = Image.fromarray((np.asarray(im).astype(float) * [0.92, 1.05, 0.85, 1]).clip(0, 255).astype(np.uint8))
            if kind == 'cottonwood': im = Image.fromarray((np.asarray(im).astype(float) * [1.1, 1.08, 0.7, 1]).clip(0, 255).astype(np.uint8))
            im.save(f'{OUT}/trees/{kind}_{i}.png', optimize=True)

def fir(r, seed):
    R_ = M(r); S_ = 2 * R_ + 8; Y, X = np.mgrid[0:S_, 0:S_]; cx = cy = S_ / 2; ang = np.arctan2(Y - cy, X - cx); dist = np.hypot(X - cx, Y - cy)
    spikes = 0.82 + 0.16 * np.abs(np.sin(ang * 7 + seed)) + (vnoise(X, Y, 6, seed) - .5) * .3; m = dist < R_ * spikes
    tier = fbm(X + seed * 50, Y, 10, seed, 3) * .35 + (1 - dist / R_) * .5            # lumpy boughs, brighter toward the top
    c = hx('#2f4232')[None, None] * (0.55 + tier[..., None] * 0.9 + (rnd(X, Y, seed) > .85)[..., None] * .2)
    a = np.zeros((S_, S_, 4), np.uint8); a[..., :3] = np.clip(c, 0, 255); a[..., 3] = np.where(m, 255, 0); return Image.fromarray(a)
def vine(seed):
    S_ = M(1.6); a = np.zeros((S_, S_, 4), np.uint8); im = Image.fromarray(a); d = ImageDraw.Draw(im); r = np.random.default_rng(seed)
    for _ in range(40):
        x, y = r.uniform(30, S_ - 30), r.uniform(10, S_ - 10); c = (int(r.uniform(70, 120)), int(r.uniform(90, 120)), int(r.uniform(40, 60)), 255) if r.random() < .75 else (150, 90, 40, 255)
        d.ellipse([x - 10, y - 8, x + 10, y + 8], fill=c)
    return im

if __name__ == '__main__':
    import sys
    if 'tiles' in sys.argv: bake_tiles(); canopies()
    river, creek = land(); roads(); town(); rural(); plants(river, creek); logic(); wild(); micro()
    plantKinds = plant_sprites()
    for name, r in AREAS: zone(name, 'area', r)
    ex, spawns, squads = tactical()
    Image.fromarray(splat, 'L').save(f'{OUT}/splat.png', optimize=True)
    world = dict(w=W, h=H, res=RES, mats=MATS, tile=TILE, roofs=list(ROOFS), splat='willamette/splat.png', buildings=buildings, colliders=colliders, windows=windows, doors=doors,
                 stairs=stairs_, trees=trees, plants=__import__('base64').b64encode(np.array(plants_, np.int16).tobytes()).decode(), plantKinds=plantKinds, plantNames=PLANT_KINDS, wildlife=SL('wildlife'),
                 soft={k: (1.7 if k in ('pasture', 'cured', 'tall', 'mud', 'leaf', 'lawn', 'bramble', 'duff', 'stubble') else 0.35 if k in ('asphalt', 'concrete', 'gravel') else 0.8) for k in MATS}, objects=objects, zones=zones, loot=loot, extracts=ex, spawns=spawns, squads=squads,
                 treeKinds={k: len([f for f in os.listdir(f'{OUT}/trees') if f.startswith(k + '_')]) for k in ('maple', 'oak', 'cottonwood', 'willow', 'hazel', 'fir', 'vine')})
    json.dump(world, open(f'{OUT}/world.json', 'w'), separators=(',', ':'), default=lambda o: o.item() if hasattr(o, 'item') else str(o))
    print('buildings', len(buildings), 'colliders', len(colliders), 'trees', len(trees), 'objects', len(objects), 'loot', len(loot), 'doors', len(doors), 'windows', len(windows))
    print('json MB', os.path.getsize(f'{OUT}/world.json') / 1e6, 'splat MB', os.path.getsize(f'{OUT}/splat.png') / 1e6)
