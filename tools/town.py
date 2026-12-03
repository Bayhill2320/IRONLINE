"""Marlow, Main Street: the 0.3 fighting ground, about 120 x 80 m at 96 px = 1 m.
One layout in metres drives both the art (drawn in seamless 2048 px tiles) and the game data (marlow.json).
The approved Ray's Diner interior is reused pixel for pixel from the 0.1/0.2 block."""
import json, math, os, sys
import numpy as np
from PIL import Image, ImageDraw
from engine import ramp, grain, stripes
import scene96 as S
from biome import GRASS, GOLD, LEAF

PPM = 96
M = lambda v: int(round(v * PPM))
WM, HM = 120, 80
W, H = M(WM), M(HM)
TILE = 2048
OUT = '/home/claude/ironline/public/assets'
IMG = f'{OUT}/img'; os.makedirs(f'{IMG}/marlow', exist_ok=True)

# ====================================================================== world-coherent noise (no seams between tiles)
def _hash(ix, iy, seed):
    h = (ix.astype(np.int64) * 73856093) ^ (iy.astype(np.int64) * 19349663) ^ (seed * 83492791)
    h = (h ^ (h >> 13)) * 1274126177
    return ((h ^ (h >> 16)) & 0xFFFF) / 65535.0

def vnoise(X, Y, cell, seed):
    fx, fy = X / cell, Y / cell
    ix, iy = np.floor(fx).astype(np.int64), np.floor(fy).astype(np.int64)
    tx, ty = fx - ix, fy - iy
    tx, ty = tx * tx * (3 - 2 * tx), ty * ty * (3 - 2 * ty)
    a, b = _hash(ix, iy, seed), _hash(ix + 1, iy, seed)
    c, d = _hash(ix, iy + 1, seed), _hash(ix + 1, iy + 1, seed)
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty

def fbm(X, Y, cell, seed, oct=3):
    v, amp, tot = 0, 1, 0
    for o in range(oct):
        v = v + vnoise(X, Y, cell / 2 ** o, seed + o * 17) * amp; tot += amp; amp *= 0.5
    return v / tot

def rnd(X, Y, seed):
    return _hash(X, Y, seed)

hx = lambda c: np.array([int(c[1:3], 16), int(c[3:5], 16), int(c[5:7], 16)], float)
BAYER = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]) / 16.0

def shade(base, X, Y, seed, cell=40, amp=0.5, fine=0.12):
    n = fbm(X, Y, cell, seed)
    k = 1 + (n - 0.5) * amp + (rnd(X, Y, seed + 5) - 0.5) * fine + (BAYER[Y % 4, X % 4] - .5) * 0.04
    return hx(base)[None, None, :] * k[..., None]

def specks(a, X, Y, seed, rate, cols):
    r = rnd(X // 2, Y // 2, seed)
    for i, c in enumerate(cols):
        m = (r > 1 - rate * (i + 1) / len(cols)) & (r <= 1 - rate * i / len(cols))
        a[m] = np.array(c, float)
    return a

# ---------------------------------------------------------------- surface textures (take world pixel coords)
def t_concrete(X, Y, ox=0, oy=0, slab=1.5):
    a = shade('#8d8a82', X, Y, 3, 50, 0.4, 0.14)
    a = specks(a, X, Y, 31, 0.05, [(120, 116, 108), (160, 156, 148), (98, 94, 88)])
    j = (((X - ox) % M(slab)) < 3) | (((Y - oy) % M(slab)) < 3); a[j] *= 0.62
    st = fbm(X, Y, 70, 9) > 0.72; a[st] *= 0.93
    return a

def t_asphalt(X, Y):
    a = shade('#3d3f42', X, Y, 4, 34, 0.5, 0.18)
    a = specks(a, X, Y, 41, 0.12, [(78, 78, 80), (30, 30, 32), (96, 94, 90), (58, 58, 60)])
    oil = fbm(X, Y, 90, 12) > 0.68; a[oil] = a[oil] * 0.7 + np.array([20, 22, 26]) * 0.3
    return a

def t_gravel(X, Y):
    a = shade('#6c675e', X, Y, 5, 30, 0.45, 0.2)
    return specks(a, X, Y, 51, 0.35, [(120, 114, 104), (84, 80, 72), (150, 144, 132), (58, 56, 52), (104, 96, 84)])

def t_grass(X, Y, gold=0.25):
    g = shade(GRASS, X, Y, 6, 26, 0.5, 0.1)
    t = np.clip((fbm(X, Y, 120, 7) - (1 - gold * 2)) * 2.5, 0, 1)[..., None] * 0.55
    gd = shade(GOLD, X, Y, 8, 26, 0.4, 0.1)
    a = g * (1 - t) + gd * t
    r = rnd(X, Y // 2, 61)
    a[r > 0.86] *= 1.2; a[r < 0.12] *= 0.74                                   # blades
    return a

def t_dirt(X, Y):
    a = shade('#6a5a44', X, Y, 9, 36, 0.4, 0.15)
    return specks(a, X, Y, 71, 0.06, [(90, 78, 60), (52, 44, 34)])

def t_wood(X, Y):
    """Plank floor, planks run east-west, 0.15 m wide."""
    pw = M(0.15); row = Y // pw; plen = M(2.4)
    off = (rnd(row, row * 0, 81) * plen).astype(np.int64); col = (X + off) // plen
    tone = 0.78 + 0.36 * rnd(row, col, 82)
    a = hx('#7a5a3c')[None, None, :] * tone[..., None]
    a *= (1 + (vnoise(X * 0.15, Y * 3.0, 6, 83) - .5) * 0.25)[..., None]       # grain along the plank
    a[(Y % pw) < 2] *= 0.55; a[((X + off) % plen) < 2] *= 0.6
    a *= (0.85 + 0.25 * fbm(X, Y, 80, 84))[..., None]
    return a

def t_lino(X, Y):
    sq = M(0.3); chk = ((X // sq + Y // sq) % 2) == 0
    a = np.where(chk[..., None], hx('#cfc8b4')[None, None], hx('#8a9a8c')[None, None])
    a = a * (0.8 + 0.3 * fbm(X, Y, 60, 91))[..., None]
    a[((X % sq) < 2) | ((Y % sq) < 2)] *= 0.82
    return a

def t_concrete_floor(X, Y):
    a = shade('#77746c', X, Y, 95, 60, 0.3, 0.08)
    a[fbm(X, Y, 50, 96) > 0.68] *= 0.85
    return a

def t_roof(X, Y, seed=10):
    a = shade('#55524c', X, Y, seed, 20, 0.45, 0.2)
    a = specks(a, X, Y, seed + 1, 0.2, [(120, 116, 108), (60, 58, 54), (88, 84, 78), (140, 132, 120)])
    pud = fbm(X, Y, 80, seed + 2) > 0.7; a[pud] = a[pud] * 0.55 + np.array([62, 70, 76]) * 0.45
    return a

def t_shingle(X, Y, seed=20, col='#5c4a40'):
    rw, rh = M(0.33), M(0.2); row = Y // rh; off = (row % 2) * (rw // 2)
    t = 0.8 + 0.35 * rnd((X + off) // rw, row, seed)
    a = hx(col)[None, None] * t[..., None]
    a[(Y % rh) < 3] *= 0.6; a[((X + off) % rw) < 2] *= 0.7
    a *= (0.85 + 0.3 * fbm(X, Y, 70, seed + 1))[..., None]
    return a

TEX = dict(concrete=t_concrete, asphalt=t_asphalt, gravel=t_gravel, grass=t_grass, dirt=t_dirt, wood=t_wood, lino=t_lino, cfloor=t_concrete_floor)
STEP = dict(concrete='concrete', asphalt='asphalt', gravel='gravel', grass='grass', dirt='grass', wood='wood', lino='tile', cfloor='concrete', tile='tile', roof='concrete')

# ====================================================================== the layout (metres)
surfaces = []        # painted in order; later wins
def surf(kind, x0, y0, x1, y1): surfaces.append((kind, (x0, y0, x1, y1)))

colliders, windows, doors, zones, roofs, closed, trees, cars, props = [], [], [], [], [], [], [], [], []
def col(m, x0, y0, x1, y1, **kw): colliders.append(dict(r=[round(x0, 3), round(y0, 3), round(x1, 3), round(y1, 3)], m=m, **kw))
def win(x0, y0, x1, y1, broken=False):
    i = len(windows); windows.append(dict(id=i, r=[x0, y0, x1, y1], broken=broken)); col('glass', x0, y0, x1, y1, win=i)
def door(id_, hx_, hy_, ln, closed_, open_, start='closed'): doors.append(dict(id=id_, hinge=[hx_, hy_], len=ln, closed=closed_, open=open_, start=start))
def zone(name, area, *r): zones.append(dict(name=name, area=area, rect=list(r)))

def hwall(y0, y1, x0, x1, gaps=(), m='brick', glass=()):
    """Horizontal wall from x0 to x1 with door gaps and glass panes [(a, b, broken)]."""
    cuts = sorted([(a, b, 'gap') for a, b in gaps] + [(a, b, 'glass', *rest) for a, b, *rest in glass])
    x = x0
    for a, b, kind, *rest in cuts:
        if a > x: col(m, x, y0, a, y1)
        if kind == 'glass': win(a, y0, b, y1, bool(rest and rest[0]))
        x = b
    if x < x1: col(m, x, y0, x1, y1)

def vwall(x0, x1, y0, y1, gaps=(), m='brick', glass=()):
    cuts = sorted([(a, b, 'gap') for a, b in gaps] + [(a, b, 'glass', *rest) for a, b, *rest in glass])
    y = y0
    for a, b, kind, *rest in cuts:
        if a > y: col(m, x0, y, x1, a)
        if kind == 'glass': win(x0, a, x1, b, bool(rest and rest[0]))
        y = b
    if y < y1: col(m, x0, y, x1, y1)

MAIN = 'MARLOW · MAIN STREET'
# --- ground
surf('grass', 0, 0, WM, HM)
surf('gravel', 0, 15, 72, 19)                       # back alley
surf('asphalt', 0, 34, WM, 44)                      # Main Street
surf('concrete', 0, 31.5, WM, 34); surf('concrete', 0, 44, WM, 46.5)      # sidewalks
surf('asphalt', 70, 46.5, 78, HM); surf('concrete', 67.5, 46.5, 70, HM); surf('concrete', 78, 46.5, 80.5, HM)   # Oak Street
surf('concrete', 24, 19, 28.4, 31.5)               # passage hardware | diner
surf('gravel', 28.4, 19, 44.8, 25.05)              # diner back lot
surf('concrete', 44.8, 19, 48, 31.5)               # passage diner | drug store
surf('gravel', 64, 19, 72, 31.5)                    # vacant lot
surf('concrete', 86, 19, 90, 31.5)
surf('dirt', 84, 52, 118, 54); surf('dirt', 98, 46.5, 100, 78)            # park paths
surf('concrete', 18, 46.5, 22, 60); surf('concrete', 34, 46.5, 38, 60); surf('concrete', 62, 46.5, 67.5, 60)

zone(None, MAIN, 0, 31.5, WM, 46.5)
zone(None, 'MARLOW · BACK ALLEY', 0, 15, 72, 19)
zone(None, 'MARLOW · OAK STREET', 67.5, 46.5, 80.5, HM)
zone('Marlow Park', 'MARLOW · OAK STREET', 80.5, 46.5, WM, HM)

# --- Marlow Hardware (enterable): x 6..24, y 19..31.5
surf('wood', 6.25, 19.25, 23.75, 31.25)
hwall(19, 19.25, 6, 24, gaps=[(8, 9)])                                          # back wall, back door
vwall(6, 6.25, 19, 31.5); vwall(23.75, 24, 19, 31.5)
hwall(31.25, 31.5, 6, 24, gaps=[(14.4, 15.4)], glass=[(7, 13), (16.5, 23)])
hwall(23.5, 23.7, 6.25, 23.75, gaps=[(19, 20)], m='wood')                        # storeroom
door('hw_back', 8, 19.125, 1, 0, 70); door('hw_front', 14.4, 31.375, 1, 0, -70); door('hw_store', 19, 23.6, 1, 0, 75)
for sx in (8.2, 10.6, 13.0):
    col('wood', sx, 24.8, sx + 0.6, 28.6, shelf=1)
col('wood', 15.4, 24.4, 23.5, 25.0, shelf=1)                                     # wall shelving
col('low', 17.2, 28.3, 22.4, 28.95)                                              # counter
col('low', 7, 20, 8.6, 21.3); col('low', 10, 20, 11.6, 21.3); col('low', 15, 20.2, 16.2, 22.6)   # pallets and crates
zone('Marlow Hardware', MAIN, 6.25, 23.7, 23.75, 31.25); zone('Marlow Hardware · storeroom', MAIN, 6.25, 19.25, 23.75, 23.5)
roofs.append(dict(id='hardware', r=[5.8, 18.8, 24.2, 31.5], inside=[6.25, 19.25, 23.75, 31.25], style='flat', seed=12))

# --- Ray's Diner (approved art, reused): old block offset by (28, 25.25)
DOX, DOY = 28.0, 25.25
OLD_C = [dict(r=[0.4, 0, 0.6, 6.25], m='brick'), dict(r=[16.6, 0, 16.8, 6.25], m='brick')]
OLD_WIN = [(1.0, 3.6), (4.4, 7.6), (10.2, 13.0), (13.6, 16.2)]
hwall(DOY - 0.2, DOY, 28.4, 44.8, gaps=[(32.8, 33.8)])                          # new back wall + back door
door('diner_back', 32.8, DOY - 0.1, 1, 0, -70)
for c in OLD_C: col(c['m'], c['r'][0] + DOX, c['r'][1] + DOY, c['r'][2] + DOX, c['r'][3] + DOY)
x = 0.6; front = []
for i, (a0, a1) in enumerate(OLD_WIN):
    seg = [(x, a0)]
    for s0, s1 in seg:
        if s1 > s0:
            if s0 < 8.4 < s1: col('wood', s0 + DOX, 6.0 + DOY, 8.4 + DOX, 6.25 + DOY); col('wood', 9.4 + DOX, 6.0 + DOY, s1 + DOX, 6.25 + DOY)
            else: col('wood', s0 + DOX, 6.0 + DOY, s1 + DOX, 6.25 + DOY)
    win(a0 + DOX, 6.0 + DOY, a1 + DOX, 6.25 + DOY, broken=(i == 3)); x = a1
col('wood', x + DOX, 6.0 + DOY, 16.6 + DOX, 6.25 + DOY)
for r_, m_ in [((0.6, 1.15, 5.2, 1.35), 'wood'), ((6.2, 1.15, 9.6, 1.35), 'wood'), ((12.6, 1.15, 16.6, 1.35), 'wood'), ((9.6, 1.15, 12.6, 1.35), 'low'),
               ((0.8, 0.1, 4.0, 0.95), 'low'), ((6.4, 0.1, 9.2, 0.95), 'low'), ((13.0, 0.1, 16.2, 0.95), 'low'), ((1.4, 2.0, 12.6, 2.7), 'low'),
               *[((bx, 4.45, bx + 1.75, 5.9), 'low') for bx in (1.2, 3.4, 10.5, 12.7, 14.9)], ((5.6, 4.6, 6.4, 5.4), 'low')]:
    col(m_, r_[0] + DOX, r_[1] + DOY, r_[2] + DOX, r_[3] + DOY)
door('diner_front', 8.4 + DOX, 6.125 + DOY, 1, 0, 60, 'open'); door('diner_kitchen', 5.2 + DOX, 1.25 + DOY, 1, 0, -85)
surf('tile', 0.6 + DOX, DOY, 16.6 + DOX, 6.0 + DOY)
zone("Ray's Diner", MAIN, 0.6 + DOX, 1.35 + DOY, 16.6 + DOX, 6.0 + DOY); zone("Ray's Diner · kitchen", MAIN, 0.6 + DOX, DOY, 16.6 + DOX, 1.15 + DOY)
roofs.append(dict(id='diner', img='diner_roof.png', x=0.4 + DOX, y=DOY - 0.2, inside=[0.6 + DOX, DOY, 16.6 + DOX, 6.0 + DOY]))
awnings = [dict(img='diner_awning.png', x=0.6 + DOX, y=6.25 + DOY, under=[0.6 + DOX, 6.25 + DOY, 16.6 + DOX, 7.65 + DOY])]
col('car', 37, 21.6, 39, 23, dumpster=1)                                                      # dumpster
zone('Behind the diner', 'MARLOW · BACK ALLEY', 28.4, 19, 44.8, 25.05)

# --- Marlow Drug (enterable): x 48..64, y 20..31.5
surf('lino', 48.25, 20.25, 63.75, 31.25)
hwall(20, 20.25, 48, 64)
vwall(48, 48.25, 20, 31.5, gaps=[(22.5, 23.5)]); vwall(63.75, 64, 20, 31.5)
hwall(31.25, 31.5, 48, 64, gaps=[(54, 55)], glass=[(49, 53), (57, 62.5)])
hwall(23.8, 24.0, 48.25, 63.75, gaps=[(60, 61)], m='wood')
door('drug_side', 48.125, 22.5, 1, 90, 160); door('drug_front', 54, 31.375, 1, 0, -70, 'open'); door('drug_back', 60, 23.9, 1, 0, 75)
col('low', 51, 24.9, 62, 25.6)                                                    # pharmacy counter
for sy in (27.0, 29.0):
    col('wood', 50, sy, 58.5, sy + 0.55, shelf=1)
col('wood', 48.3, 26, 48.9, 30.5, shelf=1)
col('low', 59.5, 28.5, 62.5, 29.2)                                                # register counter
zone('Marlow Drug', MAIN, 48.25, 24.0, 63.75, 31.25); zone('Marlow Drug · back room', MAIN, 48.25, 20.25, 63.75, 23.8)
roofs.append(dict(id='drug', r=[47.8, 19.8, 64.2, 31.5], inside=[48.25, 20.25, 63.75, 31.25], style='flat', seed=14))

# --- closed buildings (roof only, solid): name, rect, roof style
CLOSED = [('Post Office', (72, 20, 86, 31.5), 'flat'), ('Feed & Seed', (90, 13, 116, 31.5), 'metal'),
          ('First Bank of Marlow', (4, 46.5, 18, 58), 'flat'), ('Laundromat', (22, 46.5, 34, 56), 'flat'), ('Grange Hall', (38, 46.5, 62, 60), 'shingle'),
          ('', (8, 2, 18, 10), 'shingle'), ('', (30, 2, 40, 10), 'shingle'), ('', (52, 3, 62, 11), 'shingle'),
          ('', (6, 65, 16, 73), 'shingle'), ('', (26, 64, 36, 72), 'shingle'), ('', (46, 66, 58, 74), 'shingle'), ('', (88, 66, 94, 71), 'gazebo')]
for name, r, style in CLOSED:
    closed.append(dict(name=name, r=r, style=style))
    if style == 'gazebo': continue
    col('brick', *r)
zone('Feed & Seed', 'MARLOW · MAIN STREET', 86, 13, 120, 31.5)
zone('Grange Hall', MAIN, 38, 46.5, 62, 60)
# gazebo: four posts and a low rail
for px, py in ((88, 66), (93.8, 66), (88, 70.8), (93.8, 70.8)): col('brick', px, py, px + 0.2, py + 0.2)

# --- fences: board fences block sight (bullets pass); picket fences only block movement
FENCE = []
def fence(kind, x0, y0, x1, y1, gaps=()):
    m = 'wood' if kind == 'board' else 'low'
    if y0 == y1:
        segs, x = [], x0
        for a, b in sorted(gaps): segs.append((x, a)); x = b
        segs.append((x, x1))
        for a, b in segs:
            if b > a: col(m, a, y0 - 0.06, b, y0 + 0.06, fence=1); FENCE.append((kind, a, y0, b, y0))
    else:
        segs, y = [], y0
        for a, b in sorted(gaps): segs.append((y, a)); y = b
        segs.append((y, y1))
        for a, b in segs:
            if b > a: col(m, x0 - 0.06, a, x0 + 0.06, b, fence=1); FENCE.append((kind, x0, a, x0, b))
fence('board', 0, 14.8, 70, 14.8, gaps=[(12, 13.2), (35, 36.2), (56, 57.2)])
fence('board', 24, 0, 24, 14.8); fence('board', 46, 0, 46, 14.8); fence('board', 70, 0, 70, 14.8, gaps=[(9, 10.2)])
fence('picket', 0, 62, 66, 62, gaps=[(10, 11.2), (30, 31.2), (50, 51.2)])
fence('picket', 21, 62, 21, HM); fence('picket', 42, 62, 42, HM)
zone(None, 'MARLOW · BACKYARDS', 0, 0, 70, 14.8); zone(None, 'MARLOW · BACKYARDS', 0, 60, 66, HM)
zone(None, 'MARLOW · ORCHARD', 70, 0, WM, 13)

# --- trees (trunk is solid; canopy is an overlay drawn above people and fades when you're under it)
R = np.random.default_rng(7)
def tree(x, y, r=2.6, kind='maple'): trees.append(dict(x=x, y=y, r=r, kind=kind)); col('brick', x - 0.18, y - 0.18, x + 0.18, y + 0.18, tree=1)
for x, y in [(4, 6), (21, 4), (44, 7), (27, 12), (64, 5), (2, 70), (19, 77), (39, 68), (61, 77), (64, 66)]: tree(x, y, R.uniform(2.2, 3.0))
for i in range(5):
    for j in range(2): tree(76 + i * 9, 3 + j * 6, 2.2, 'hazel')                   # orchard rows
for x, y in [(86, 50), (95, 57), (108, 50), (113, 60), (104, 69), (84, 76), (116, 75), (90, 60)]: tree(x, y, R.uniform(2.6, 3.4))
props += [('bench', 102, 52.4, 0), ('bench', 96, 55.6, 0), ('bench', 101.2, 62, 90)]
for x0, y0, x1, y1 in [(101, 52.15, 103, 52.65), (95, 55.35, 97, 55.85), (100.95, 61, 101.45, 63)]: col('low', x0, y0, x1, y1, prop=1)
# --- vehicles: (x, y, angle, burned) centre in metres; collider = rotated box approximated by its bounds
for cx, cy, ang, burned in [(43, 35.6, 7, True), (60.5, 41.6, -176, False), (18, 42, 182, False), (100, 37.2, 18, True), (73.8, 60, 95, False), (67, 26, 80, False)]:
    cars.append(dict(x=cx, y=cy, a=ang, burned=burned))
    a = math.radians(ang); hw, hh = 2.3 * abs(math.cos(a)) + 0.9 * abs(math.sin(a)), 2.3 * abs(math.sin(a)) + 0.9 * abs(math.cos(a))
    col('car', cx - hw + 0.15, cy - hh + 0.1, cx + hw - 0.15, cy + hh - 0.1, vehicle=1)
# map edges
col('brick', -1, -1, WM + 1, 0); col('brick', -1, HM, WM + 1, HM + 1); col('brick', -1, 0, 0, HM); col('brick', WM, 0, WM + 1, HM)

EXTRACTS = [dict(name='EXTRACT · EAST ROAD', r=[116.5, 34, WM, 44]), dict(name='EXTRACT · OAK STREET SOUTH', r=[70, 77, 78, HM])]
SQUADS = [dict(id='A', faction='coalition', members=[[41, 37.5, 180], [46, 32.8, 220], [36, 22, 90]],
               patrol=[[46, 38], [56, 38.5], [56, 33], [46.4, 25], [36, 21], [26, 25], [26, 33], [40, 38]]),
          dict(id='B', faction='coalition', members=[[74, 54, 270], [86, 58, 200], [80, 70, 90]],
               patrol=[[74, 50], [74, 72], [88, 74], [106, 64], [100, 53], [84, 52]])]

# ====================================================================== rendering
def paint_tile(tx, ty):
    x0, y0 = tx * TILE, ty * TILE; w, h = min(TILE, W - x0), min(TILE, H - y0)
    Y, X = np.mgrid[y0:y0 + h, x0:x0 + w]
    img = np.zeros((h, w, 3))
    for kind, (a, b, c, d) in surfaces:
        px0, py0, px1, py1 = max(M(a), x0), max(M(b), y0), min(M(c), x0 + w), min(M(d), y0 + h)
        if px1 <= px0 or py1 <= py0: continue
        sl = (slice(py0 - y0, py1 - y0), slice(px0 - x0, px1 - x0))
        fn = TEX.get(kind)
        if fn is None: continue
        img[sl] = fn(X[sl], Y[sl], M(a), M(b)) if kind == 'concrete' else fn(X[sl], Y[sl])
    # curbs and road paint
    def band(y_a, y_b, xa, xb, c):
        py0, py1, px0, px1 = max(M(y_a), y0), min(M(y_b), y0 + h), max(M(xa), x0), min(M(xb), x0 + w)
        if py1 > py0 and px1 > px0: img[py0 - y0:py1 - y0, px0 - x0:px1 - x0] = c
    band(33.83, 34, 0, WM, (152, 148, 140)); band(44, 44.17, 0, 67.5, (152, 148, 140)); band(44, 44.17, 80.5, WM, (152, 148, 140))
    band(46.5, HM, 69.83, 70, (152, 148, 140)); band(46.5, HM, 78, 78.17, (152, 148, 140))
    for xd in np.arange(0, WM, 4):
        if 68 < xd < 80: continue
        py0, py1, px0, px1 = max(M(38.94), y0), min(M(39.06), y0 + h), max(M(xd), x0), min(M(xd + 2.2), x0 + w)
        if py1 > py0 and px1 > px0: img[py0 - y0:py1 - y0, px0 - x0:px1 - x0] = img[py0 - y0:py1 - y0, px0 - x0:px1 - x0] * .4 + np.array([172, 142, 62]) * .6
    for yd in np.arange(48, HM, 4):
        py0, py1, px0, px1 = max(M(yd), y0), min(M(yd + 2.2), y0 + h), max(M(73.94), x0), min(M(74.06), x0 + w)
        if py1 > py0 and px1 > px0: img[py0 - y0:py1 - y0, px0 - x0:px1 - x0] = img[py0 - y0:py1 - y0, px0 - x0:px1 - x0] * .4 + np.array([172, 142, 62]) * .6
    base = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).convert('RGBA')
    draw_objects(base, x0, y0)
    leaves(base, x0, y0, w, h, tx * 100 + ty)
    return base.convert('RGB')

def cpaste(base, im, x, y, x0, y0, sh=6, al=90):
    """Paste a sprite at world px (x, y) into a tile whose origin is (x0, y0), with its drop shadow, clipped."""
    for img_, dx, dy in ((None, sh, sh), (im, 0, 0)):
        if img_ is None:
            if not sh: continue
            a = np.asarray(im)[..., 3] > 0
            img_ = Image.new('RGBA', im.size); img_.putalpha(Image.fromarray((a * al).astype(np.uint8)))
        px, py = int(x + dx - x0), int(y + dy - y0)
        l, t = max(0, -px), max(0, -py); r, b = min(img_.width, base.width - px), min(img_.height, base.height - py)
        if r <= l or b <= t: continue
        base.alpha_composite(img_.crop((l, t, r, b)), (px + l, py + t))

_cache = {}
def rect_spr(w, h, colr, R=6, tex=None, rad=4, key=None):
    k = key or (w, h, colr, R, rad)
    if k not in _cache: _cache[k] = S.prop(lambda W_, H_: [('rrect', (2, 2, W_ - 3, H_ - 3), rad)], w + 4, h + 4, ramp(colr), R, tex)
    return _cache[k]
def circ_spr(r, colr):
    k = ('c', r, colr)
    if k not in _cache: _cache[k] = S.prop(lambda W_, H_: [('circ', (r + 2, r + 2), r)], 2 * r + 5, 2 * r + 5, ramp(colr), max(3, r // 2))
    return _cache[k]

def inside(rr, x0, y0, pad=600):
    return not (M(rr[2]) + pad < x0 or M(rr[0]) - pad > x0 + TILE or M(rr[3]) + pad < y0 or M(rr[1]) - pad > y0 + TILE)

def draw_objects(base, x0, y0):
    d = ImageDraw.Draw(base)
    T = lambda x, y: (M(x) - x0, M(y) - y0)
    # diner patch (approved art)
    old = _old_diner()
    cpaste(base, old, M(0.4 + DOX), M(DOY), x0, y0, sh=0)
    # closed buildings: roofs drawn straight onto the ground
    for cb in closed:
        r = cb['r']
        if not inside(r, x0, y0): continue
        roof_img = closed_roof(cb)
        cpaste(base, roof_img, M(r[0]), M(r[1]), x0, y0, sh=14, al=110)
    # walls
    WALL, CAP = (70, 66, 60), (96, 92, 86)
    for c in colliders:
        m, r = c['m'], c['r']
        if not inside(r, x0, y0, 50) or c.get('tree') or c.get('fence') or c.get('prop') or c.get('vehicle'): continue
        if r[0] < 0 or r[1] < 0 or r[2] > WM or r[3] > HM: continue
        if DOX + 0.3 < r[0] and r[2] < DOX + 16.9 and DOY - 0.01 < r[1] < DOY + 6.3: continue   # already in the diner art
        if m == 'brick' and (r[2] - r[0] < 0.4 or r[3] - r[1] < 0.4) and not any(cb['r'] == tuple(r) for cb in closed):
            a, b = T(r[0], r[1]); cc, dd = T(r[2], r[3])
            d.rectangle((a, b, cc, dd), fill=WALL); d.line((a, b, cc, b), fill=CAP, width=3); d.line((a, b, a, dd), fill=CAP, width=3)
        elif m == 'wood' and not c.get('shelf') and (r[2] - r[0] < 0.4 or r[3] - r[1] < 0.4):
            a, b = T(r[0], r[1]); cc, dd = T(r[2], r[3]); d.rectangle((a, b, cc, dd), fill=(96, 88, 78)); d.line((a, b, cc, b), fill=(128, 120, 108), width=2)
        elif c.get('shelf'):
            shelf(base, r, x0, y0)
        elif m == 'low' and r[2] - r[0] > 2.5 and r[3] - r[1] < 0.9:                  # counters
            cpaste(base, rect_spr(M(r[2] - r[0]), M(r[3] - r[1]), '#6a5a48', R=10, tex=None), M(r[0]) - 2, M(r[1]) - 2, x0, y0, sh=6)
        elif m == 'low' and r[2] - r[0] <= 2.5 and r[3] - r[1] <= 2.6 and r[2] - r[0] > 0.5:   # pallets / crates
            pallet(base, r, x0, y0)
        elif c.get('dumpster'):                                         # dumpster
            cpaste(base, rect_spr(M(r[2] - r[0]), M(r[3] - r[1]), '#2f4a3a', R=8, rad=3), M(r[0]) - 2, M(r[1]) - 2, x0, y0, sh=10)
    for w_ in windows:
        r = w_['r']
        if not inside(r, x0, y0, 50) or (DOX < r[0] < DOX + 17 and DOY < r[1] < DOY + 7): continue
        a, b = T(r[0], r[1]); cc, dd = T(r[2], r[3])
        d.rectangle((a, b, cc, dd), fill=(70, 66, 60)); horiz = (r[2] - r[0]) > (r[3] - r[1])
        if horiz: d.rectangle((a, b + 5, cc, dd - 5), fill=(128, 160, 172)); d.line((a + 8, b + 9, a + 40, b + 9), fill=(214, 232, 238), width=2)
        else: d.rectangle((a + 5, b, cc - 5, dd), fill=(128, 160, 172))
    # sidewalk glass under the diner's broken window (it was outside the old patch)
    rg = np.random.default_rng(3)
    for _ in range(160):
        gx, gy = M(13.6 + DOX) + rg.integers(-20, M(2.6) + 20) - x0, M(6.25 + DOY) + rg.integers(4, 150) - y0
        s = int(rg.integers(2, 6)); d.polygon([(gx, gy), (gx + s, gy + 1), (gx + 1, gy + s)], fill=(200, 222, 228) if rg.random() < .7 else (150, 176, 186))
    # fences
    for kind, a_, b_, c_, d_ in FENCE:
        p0, p1 = T(a_, b_), T(c_, d_)
        if kind == 'board':
            d.line((p0, p1), fill=(74, 58, 42), width=12); d.line((p0, p1), fill=(112, 88, 62), width=6)
            n = int(max(abs(c_ - a_), abs(d_ - b_)) / 0.15)
            for i in range(n + 1):
                q = (p0[0] + (p1[0] - p0[0]) * i / max(1, n), p0[1] + (p1[1] - p0[1]) * i / max(1, n))
                d.line((q[0] - 1, q[1] - 1, q[0] + 1, q[1] + 1), fill=(64, 50, 36), width=2)
        else:
            d.line((p0, p1), fill=(206, 200, 188), width=3)
            n = int(max(abs(c_ - a_), abs(d_ - b_)) / 0.12)
            for i in range(n + 1):
                q = (p0[0] + (p1[0] - p0[0]) * i / max(1, n), p0[1] + (p1[1] - p0[1]) * i / max(1, n))
                d.rectangle((q[0] - 3, q[1] - 3, q[0] + 3, q[1] + 3), fill=(222, 216, 204), outline=(150, 146, 138))
    # vehicles
    for cv in cars:
        if not inside((cv['x'] - 3, cv['y'] - 3, cv['x'] + 3, cv['y'] + 3), x0, y0): continue
        im, px, py = S.car96(M(cv['x']), M(cv['y']), cv['a'], burned=cv['burned'])
        cpaste(base, im, px, py, x0, y0, 10, 100)
    # tree trunks (canopies are overlays)
    for t in trees:
        if not inside((t['x'] - 1, t['y'] - 1, t['x'] + 1, t['y'] + 1), x0, y0): continue
        cpaste(base, circ_spr(M(0.2), '#4a3a2c'), M(t['x'] - 0.2) - 2, M(t['y'] - 0.2) - 2, x0, y0, sh=4)
    for kind, x, y, a in props:
        if kind == 'bench':
            w, h = (M(2.0), M(0.5)) if a == 0 else (M(0.5), M(2.0))
            cpaste(base, rect_spr(w, h, '#6a5038', R=8, tex=stripes(w + 4, h + 4, 12, 0 if a == 0 else 1, -0.5), key=('bench', a)), M(x) - w // 2, M(y) - h // 2, x0, y0, sh=6)
    # props: newspaper box, power poles, manhole, hydrant, mailbox
    for (kind, x, y) in [('np', 30.4, 33.0), ('pole', 33.2, 33.45), ('pole', 63, 33.45), ('pole', 93, 33.45), ('hyd', 46, 33.4), ('mail', 70.6, 33.2), ('hole', 39.2, 35.6), ('hole', 74, 68)]:
        if not inside((x - 2, y - 2, x + 2, y + 2), x0, y0): continue
        if kind == 'np': cpaste(base, rect_spr(M(.5), M(.45), '#2f5a8a', R=8), M(x), M(y), x0, y0, 8)
        if kind == 'pole': cpaste(base, circ_spr(M(.16), '#5a4a3a'), M(x - .16), M(y - .16), x0, y0, 22); cpaste(base, rect_spr(M(1.8), M(.12), '#5a4a3a', R=4, rad=2), M(x - .9), M(y - .06), x0, y0, 22)
        if kind == 'hyd': cpaste(base, circ_spr(M(.14), '#b8402a'), M(x - .14), M(y - .14), x0, y0, 6)
        if kind == 'mail': cpaste(base, rect_spr(M(.5), M(.45), '#2a3a6a', R=8), M(x), M(y), x0, y0, 8)
        if kind == 'hole': cpaste(base, circ_spr(M(.32), '#4e4c48'), M(x - .32), M(y - .32), x0, y0, 0)
    d = ImageDraw.Draw(base)
    pts = [(M(33.2), M(33.45))] + [(M(33.2) + i * 40, M(33.45) + int(60 * math.sin(i / 6)) + i * 14) for i in range(1, 30)]
    d.line([(p[0] - x0, p[1] - y0) for p in pts], fill=(22, 22, 22), width=4)   # the downed line from the concept

def shelf(base, r, x0, y0):
    w, h = M(r[2] - r[0]), M(r[3] - r[1])
    cpaste(base, rect_spr(w, h, '#5a4a3a', R=6, rad=2), M(r[0]) - 2, M(r[1]) - 2, x0, y0, sh=8)
    d = ImageDraw.Draw(base); rg = np.random.default_rng(int(r[0] * 100 + r[1]))
    cols = [(180, 60, 40), (60, 90, 140), (210, 180, 70), (90, 120, 70), (200, 200, 196), (150, 110, 70)]
    horiz = w > h; n = int((w if horiz else h) / 22)
    for i in range(n):
        if rg.random() < 0.3: continue                                              # looted gaps
        c = cols[rg.integers(0, len(cols))]
        if horiz: a, b = M(r[0]) + 4 + i * 22 - x0, M(r[1]) + 6 - y0; d.rectangle((a, b, a + 16, b + h - 14), fill=c, outline=tuple(int(v * .6) for v in c))
        else: a, b = M(r[0]) + 6 - x0, M(r[1]) + 4 + i * 22 - y0; d.rectangle((a, b, a + w - 14, b + 16), fill=c, outline=tuple(int(v * .6) for v in c))

def pallet(base, r, x0, y0):
    w, h = M(r[2] - r[0]), M(r[3] - r[1])
    cpaste(base, rect_spr(w, h, '#8a6a44', R=6, tex=stripes(w + 4, h + 4, 14, 0, -0.6), rad=2), M(r[0]) - 2, M(r[1]) - 2, x0, y0, sh=8)
    d = ImageDraw.Draw(base)
    for i in range(2):
        a, b = M(r[0]) + 10 + i * (w // 2) - x0, M(r[1]) + 10 - y0
        d.rectangle((a, b, a + w // 2 - 20, b + h - 20), fill=(150, 120, 80), outline=(96, 74, 48), width=2)

_closed_cache = {}
def closed_roof(cb):
    r = cb['r']; key = (tuple(r), cb['style'])
    if key in _closed_cache: return _closed_cache[key]
    w, h = M(r[2] - r[0]), M(r[3] - r[1]); Y, X = np.mgrid[M(r[1]):M(r[1]) + h, M(r[0]):M(r[0]) + w]
    seed = int(r[0] * 7 + r[1])
    if cb['style'] == 'shingle':
        a = t_shingle(X, Y, seed, ['#5c4a40', '#4a4e52', '#6a4434'][seed % 3])
        a[:, w // 2 - 4:w // 2 + 4] *= 0.75                                         # ridge
    elif cb['style'] == 'metal':
        a = shade('#7a7e80', X, Y, seed, 60, 0.25, 0.05); a[(X % M(0.6)) < 6] *= 0.75
        rust = fbm(X, Y, 50, seed + 1) > 0.66; a[rust] = a[rust] * 0.6 + np.array([120, 70, 40]) * 0.4
    elif cb['style'] == 'gazebo':
        a = t_shingle(X, Y, seed, '#6a6460')
    else:
        a = t_roof(X, Y, seed)
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).convert('RGBA')
    d = ImageDraw.Draw(im)
    if cb['style'] == 'flat':
        d.rectangle((0, 0, w - 1, h - 1), outline=(126, 120, 110), width=14)
        S.paste(im, S.prop(lambda W_, H_: [('rrect', (2, 2, W_ - 3, H_ - 3), 4)], M(1.6) + 4, M(1.2) + 4, ramp('#8a8c88'), 12), int(w * 0.6), int(h * 0.25), 6)
    if cb['style'] == 'gazebo':
        im.putalpha(Image.fromarray((np.ones((h, w)) * 255).astype(np.uint8)))
    _closed_cache[key] = im
    return im

_old = None
def _old_diner():
    global _old
    if _old is None:
        src = Image.open('/home/claude/art/marlow_ground_v02.png').convert('RGBA')
        _old = src.crop((M(0.4), 0, M(16.8), M(6.25)))
    return _old

def leaves(base, x0, y0, w, h, seed):
    rg = np.random.default_rng(seed + 1000); d = ImageDraw.Draw(base)
    for _ in range(w * h // 900):
        x, y = rg.integers(0, w - 6), rg.integers(0, h - 6)
        wx, wy = (x + x0) / PPM, (y + y0) / PPM
        near = min([math.hypot(wx - t['x'], wy - t['y']) for t in trees] + [99])
        p = 0.9 if near < 4 else 0.35 if near < 8 else 0.08
        if any(r_[0] < wx < r_[2] and r_[1] < wy < r_[3] for r_ in [b['inside'] for b in roofs]): p = 0.01
        if rg.random() > p: continue
        c = (LEAF + [(120, 92, 52), (96, 74, 44), (146, 120, 60)])[rg.integers(0, len(LEAF) + 3)]; s = rg.uniform(3.5, 5.5); a = rg.uniform(0, math.pi)
        c = tuple(int(v * rg.uniform(0.75, 1.0)) for v in c)
        pts = [(x + math.cos(a) * math.cos(t) * s * (0.42 + 0.58 * abs(math.cos(t))) - math.sin(a) * math.sin(t) * s * 0.6,
                y + math.sin(a) * math.cos(t) * s * (0.42 + 0.58 * abs(math.cos(t))) + math.cos(a) * math.sin(t) * s * 0.6) for t in np.linspace(0, 2 * math.pi, 8, endpoint=False)]
        d.polygon(pts, fill=c)

def canopy(r_m, seed, kind):
    """Top-down tree crown: lumpy, early-autumn maple (green turning orange at the edges) or a hazelnut."""
    R_ = M(r_m); S_ = 2 * R_ + 8; Y, X = np.mgrid[0:S_, 0:S_]; cx = cy = S_ / 2
    ang = np.arctan2(Y - cy, X - cx); dist = np.hypot(X - cx, Y - cy)
    edge = R_ * (0.82 + 0.12 * np.sin(ang * 5 + seed) + 0.08 * np.sin(ang * 9 + seed * 2)) + (vnoise(X, Y, 18, seed) - .5) * R_ * 0.25
    m = dist < edge
    clump = fbm(X + seed * 1000, Y, 22, seed, 3)
    turn = np.clip((dist / edge) * 1.1 - 0.35 + (clump - 0.5) * 0.8, 0, 1) if kind == 'maple' else np.clip((clump - 0.6) * 2, 0, 1) * 0.3
    green, orange = hx('#4e6234'), hx('#c06a2a')
    c = green[None, None] * (1 - turn[..., None]) + orange[None, None] * turn[..., None]
    light = 0.62 + 0.55 * clump - 0.25 * ((X - cx) / R_ + (Y - cy) / R_) * 0.4
    c = c * light[..., None]
    c[(rnd(X, Y, seed + 3) > 0.9) & m] *= 1.2
    a = np.zeros((S_, S_, 4), np.uint8); a[..., :3] = np.clip(c, 0, 255); a[..., 3] = np.where(m, 255, 0)
    return Image.fromarray(a)

def export():
    # keep the approved 0.2 block for the diner patch
    cols, rows = math.ceil(W / TILE), math.ceil(H / TILE)
    only = set(sys.argv[1:])
    for ty in range(rows):
        for tx in range(cols):
            if only and f'{tx},{ty}' not in only: continue
            im = paint_tile(tx, ty)
            im.save(f'{IMG}/marlow/g_{tx}_{ty}.webp', quality=90, method=4)
            print('tile', tx, ty, os.path.getsize(f'{IMG}/marlow/g_{tx}_{ty}.webp') // 1024, 'KB', flush=True)
    # roof overlays for enterable buildings (diner keeps its approved roof)
    for b in roofs:
        if b.get('img'): continue
        r = b['r']; w, h = M(r[2] - r[0]), M(r[3] - r[1]); Y, X = np.mgrid[M(r[1]):M(r[1]) + h, M(r[0]):M(r[0]) + w]
        im = Image.fromarray(np.clip(t_roof(X, Y, b['seed']), 0, 255).astype(np.uint8)).convert('RGBA')
        d = ImageDraw.Draw(im); d.rectangle((0, 0, w - 1, h - 1), outline=(126, 120, 110), width=14)
        S.paste(im, S.prop(lambda W_, H_: [('rrect', (2, 2, W_ - 3, H_ - 3), 4)], M(1.6) + 4, M(1.2) + 4, ramp('#8a8c88'), 12), int(w * 0.55), int(h * 0.3), 6)
        im.save(f'{IMG}/roof_{b["id"]}.webp', quality=90); b['img'] = f'roof_{b["id"]}.webp'; b['x'], b['y'] = r[0], r[1]
    for i, kind in enumerate(['maple', 'maple', 'maple', 'hazel']):
        canopy(3.0 if kind == 'maple' else 2.3, 11 + i * 7, kind).save(f'{IMG}/canopy_{i}.png', optimize=True)
    for t in trees: t['img'] = (3 if t['kind'] == 'hazel' else int(t['x'] * 7 + t['y']) % 3)
    json.dump(dict(ppm=PPM, w=WM, h=HM, ground=dict(tile=TILE / PPM, cols=cols, rows=rows, path='img/marlow/g_{x}_{y}.webp'),
                   colliders=colliders, windows=windows, doors=doors,
                   surfaces=[dict(r=list(r), s=STEP[k]) for k, r in reversed(surfaces)],
                   zones=zones, roofs=roofs, awnings=awnings, trees=trees, extracts=EXTRACTS, squads=SQUADS,
                   player=[2.5, 39.0], rack=[3.5, 32.6]),
              open(f'{OUT}/marlow.json', 'w'))
    print('colliders', len(colliders), 'doors', len(doors), 'windows', len(windows))

if __name__ == '__main__':
    export()
