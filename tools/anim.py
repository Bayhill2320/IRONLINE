"""IRONLINE character frame generator (rebuilt for 0.6.8; the original anim.py was lost).

Draws the top-down 160 px character frames layer by layer, in the same style as the
existing sheets in public/assets/img/wear/: 7-step colour ramps with checkerboard
dithering, light from the upper left, a 1 px dark outline round every part, and a
soft 2 px ground shadow under skin and headwear.

Sheet layout (one PNG per layer, 18 frames per row, 160 px each):
  row 0  upper body  (UPPER names, same order as src/game/rig.ts)
  row 1  legs        (LEGS names)
  row 2  prone, dead
  row 3+ action frames (ACT names; full-body frames carry their own legs)

Usage (from the repo root, Python 3 + numpy + Pillow):
  python3 tools/anim.py samples            # contact sheet of new action frames -> /home/claude/scratch
  python3 tools/anim.py layers [ids...]    # write action rows into the layer sheets
  python3 tools/anim.py gun <id>           # draw a gun layer (all rows) from its GUNS entry
By default the original hand-approved rows 0-2 are kept as they are, and only the new
rows are written; pass --all to redraw every row with this generator.
"""
from __future__ import annotations
import math, sys, os, json
import numpy as np
from PIL import Image

S = 160
COLS = 18
OUTLINE = (12, 14, 13)
SHADOW = (8, 10, 8)
LIGHT = np.array([-0.55, -0.62, 0.56]); LIGHT = LIGHT / np.linalg.norm(LIGHT)
BAYER = (np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]) + 0.5) / 16
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEAR = os.path.join(ROOT, 'public', 'assets', 'img', 'wear')

# ---------------------------------------------------------------- colours

def hx(h): return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))

def ramp(base, n=7):
    """A 7-step ramp from one base colour, fitted to the existing sheets (dark, shadow, mid, base, light, lighter, highlight)."""
    b = np.array(hx(base) if isinstance(base, str) else base, float)
    ks = [0.27, 0.46, 0.72, 1.0, 1.27, 1.49, 1.71][:n]
    out = []
    for k in ks:
        c = b * k
        if k > 1:
            lum = c @ [0.3, 0.59, 0.11]; t = 0.28 * (k - 1) / 0.71
            c = c + (lum - c) * t
        out.append(tuple(int(v) for v in np.clip(c, 0, 255)))
    return out

def R(*hexes): return [hx(h) for h in hexes]

# Ramps lifted straight from the existing sheets where one exists.
RAMPS = {
    'skin0': R('552419', '693421', '8e442b', 'd16e39', 'a88568', 'e5b48d', 'f4e2d2'),
    'skin1': R('3c1f1a', '64392c', '985838', 'c3895e', 'd6ae90', 'e5d3c4', 'f7f1ed'),
    'leather': R('261c16', '392a1e', '4f3f2a', '655136', '786247', '9b7d57', 'ab9578'),
    'olive': R('1a1c12', '2c2e1e', '45452a', '605d3a', '7a754a', '8f8a5e', 'a4a075'),
    'black': R('0b0d0c', '151516', '1e1f21', '292c2e', '373a3c', '44484a', '52575a'),
    'gunmetal': R('121313', '191919', '252525', '313434', '404343', '4f5353', '626767'),
    'wood': R('2a140e', '3b1e16', '5a2f1b', '7d4926', '9e5d30', 'b4703c', 'c7854c'),
    'steel': R('202224', '3a3d40', '575b5f', '7a7f84', '9ca1a6', 'bfc3c7', 'e1e4e6'),
    'khaki': R('251e1a', '3d342c', '5b4e3e', '7e7156', '9b8d6d', 'aea490', 'c6bfb1'),
    'tan': R('1c1610', '2b2216', '3c321e', '4e4228', '5e5035', '716140', '8f7654'),
    'mc_green': R('16190e', '262918', '43442d', '56552d', '6e6c3a', '817f4b', '9a9859'),
    'mc_light': R('3c3e20', '66643e', '8e8656', 'a9a273', 'bbb699', 'd3d0bd', 'e6e4d8'),
    'gray': R('111112', '1d1d1e', '2e2f30', '424546', '5b5e61', '7d817d', 'a7aaac'),
    'gray_l': R('2e2f30', '575957', '74787b', '8d9092', 'afb2af', 'cccdcd', 'f0f0f0'),
    'nvg': R('0b0d0c', '141615', '1c1f1b', '292d27', '3b3f36', '4c5146', '5d6257'),
    'lens': R('061a10', '0c2c1a', '134428', '1c6438', '2e8a50', '58b878', '9de6b4'),
    'radio': R('111212', '191a1b', '222526', '2e3133', '3a3e3f', '474c4d', '5a6062'),
}
# Camo = several ramps picked by a noise field (scale in px, thresholds).
CAMO = {
    'multicam': (['tan', 'mc_green', 'mc_light', 'leather'], 5.0, [0.46, 0.62, 0.78]),
    'urban': (['gray', 'gray_l', 'black'], 4.5, [0.5, 0.78]),
}

# ---------------------------------------------------------------- noise

_noise_cache = {}
def value_noise(seed, scale, size=S):
    key = (seed, round(scale, 2))
    if key in _noise_cache: return _noise_cache[key]
    rng = np.random.default_rng(seed)
    n = int(size * 2 / scale) + 3
    g = rng.random((n, n))
    def interp(u, v):
        u = np.mod(u / scale, n - 2); v = np.mod(v / scale, n - 2)
        i = np.floor(u).astype(int); j = np.floor(v).astype(int)
        fu = u - i; fv = v - j; fu = fu * fu * (3 - 2 * fu); fv = fv * fv * (3 - 2 * fv)
        a = g[j, i]; b = g[j, i + 1]; c = g[j + 1, i]; d = g[j + 1, i + 1]
        return (a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv
    def f(u, v): return 0.8 * interp(u, v) + 0.2 * interp(u * 2.1 + 31, v * 2.1 + 17)
    _noise_cache[key] = f
    return f

# ---------------------------------------------------------------- canvas + primitives

YY, XX = np.mgrid[0:S, 0:S].astype(float)
XX += 0.5; YY += 0.5

class Part:
    """A rasterised shape: mask, normal, texture coords."""
    def __init__(self, mask, nx, ny, nz, u, v, mat, seed=0, shade=0.0, flat=False):
        self.mask, self.nx, self.ny, self.nz, self.u, self.v = mask, nx, ny, nz, u, v
        self.mat, self.seed, self.shade, self.flat = mat, seed, shade, flat

def _local(cx, cy, ang):
    dx, dy = XX - cx, YY - cy
    c, s = math.cos(ang), math.sin(ang)
    return dx * c + dy * s, -dx * s + dy * c

def ellipse(c, rx, ry, ang, mat, seed=0, shade=0.0, dome=1.0):
    lx, ly = _local(c[0], c[1], ang)
    d = (lx / rx) ** 2 + (ly / ry) ** 2
    m = d <= 1
    nzz = np.sqrt(np.clip(1 - d, 0, 1)) * dome + (1 - dome) * 0.9
    ca, sa = math.cos(ang), math.sin(ang)
    ax, ay = lx / rx, ly / ry
    return Part(m, ax * ca - ay * sa, ax * sa + ay * ca, nzz, lx, ly, mat, seed, shade)

def capsule(p0, p1, r0, r1, mat, seed=0, shade=0.0, square=False):
    x0, y0 = p0; x1, y1 = p1
    dx, dy = x1 - x0, y1 - y0; L2 = dx * dx + dy * dy + 1e-9; L = math.sqrt(L2)
    t = np.clip(((XX - x0) * dx + (YY - y0) * dy) / L2, 0, 1)
    px, py = x0 + t * dx, y0 + t * dy
    ox, oy = XX - px, YY - py
    r = r0 + (r1 - r0) * t
    if square:
        tt = ((XX - x0) * dx + (YY - y0) * dy) / L2
        across = (-(XX - x0) * dy + (YY - y0) * dx) / L
        m = (tt >= 0) & (tt <= 1) & (np.abs(across) <= r)
        q = across / r
        nx, ny = -dy / L * q, dx / L * q
        nzz = np.sqrt(np.clip(1 - q * q * 0.7, 0, 1))
        return Part(m, nx, ny, nzz, tt * L, across, mat, seed, shade)
    dist = np.hypot(ox, oy)
    m = dist <= r
    q = dist / np.maximum(r, 1e-6)
    nzz = np.sqrt(np.clip(1 - q * q, 0, 1))
    nx = ox / np.maximum(r, 1e-6); ny = oy / np.maximum(r, 1e-6)
    across = (-(XX - x0) * dy + (YY - y0) * dx) / L
    return Part(m, nx, ny, nzz, t * L, across, mat, seed, shade)

def rbox(c, w, h, ang, mat, rr=2.0, seed=0, shade=0.0, bevel=2.5):
    lx, ly = _local(c[0], c[1], ang)
    hw, hh = w / 2, h / 2
    qx, qy = np.abs(lx) - (hw - rr), np.abs(ly) - (hh - rr)
    d = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - rr
    m = d <= 0
    ex = np.clip((np.abs(lx) - (hw - bevel)) / bevel, 0, 1) * np.sign(lx)
    ey = np.clip((np.abs(ly) - (hh - bevel)) / bevel, 0, 1) * np.sign(ly)
    ca, sa = math.cos(ang), math.sin(ang)
    nx, ny = ex * ca - ey * sa, ex * sa + ey * ca
    nzz = np.sqrt(np.clip(1 - 0.55 * (ex * ex + ey * ey), 0.05, 1))
    return Part(m, nx * 0.8, ny * 0.8, nzz, lx, ly, mat, seed, shade)

def union(a: Part, b: Part):
    """Two parts painted as one (one outline, no seam)."""
    m = b.mask
    for f in ('nx', 'ny', 'nz', 'u', 'v'):
        x = getattr(a, f).copy(); x[m] = getattr(b, f)[m]; setattr(a, f, x)
    a.mask = a.mask | b.mask
    return a

# ---------------------------------------------------------------- layer canvas

class Canvas:
    def __init__(self):
        self.rgb = np.zeros((S, S, 3), np.uint8)
        self.a = np.zeros((S, S), np.uint8)
        self.lvl = np.full((S, S), -1.0)      # shade level of painted pixels (for in-layer shadows)
        self.ramp = np.zeros((S, S), int)     # which ramp id each pixel uses
        self.ramps = []

    def paint(self, p: Part, outline=True, cast=True):
        if not p.mask.any(): return
        m = p.mask
        if getattr(p, 'hole', False):
            ring = (np.roll(m, 1, 0) | np.roll(m, -1, 0) | np.roll(m, 1, 1) | np.roll(m, -1, 1)) & ~m
            self.rgb[ring] = OUTLINE; self.a[ring] = 255; self.lvl[ring] = -1
            self.a[m] = 0; self.lvl[m] = -1
            return
        if cast:
            # the part's own shadow falls on what's already drawn in this layer, down-right
            sh = np.roll(np.roll(m, 2, 0), 2, 1) & ~m & (self.lvl >= 0)
            self.lvl[sh] = np.maximum(self.lvl[sh] - 1.6, 0)
            self._recolour(sh)
        if outline:
            ring = (np.roll(m, 1, 0) | np.roll(m, -1, 0) | np.roll(m, 1, 1) | np.roll(m, -1, 1)) & ~m
            self.rgb[ring] = OUTLINE; self.a[ring] = 255; self.lvl[ring] = -1
        # light
        n = np.stack([p.nx, p.ny, p.nz], -1)
        n = n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
        ndl = np.clip(n @ LIGHT, 0, 1)
        v = 0.02 + 0.88 * ndl + p.shade
        # material
        mats = CAMO[p.mat][0] if p.mat in CAMO else [p.mat]
        if p.mat in CAMO:
            names, sc, th = CAMO[p.mat]
            f = value_noise(hash(p.mat) % 9973 + p.seed * 7, sc)
            nz = f(p.u * 0.55 + p.seed * 13.7, p.v * 1.25 + p.seed * 5.3)   # streaky along the part
            pick = np.searchsorted(np.array(th), nz)
        else:
            pick = np.zeros((S, S), int)
        lvl = np.clip(v * 6.0, 0, 6)
        for k, name in enumerate(mats):
            if name not in self.ramps: self.ramps.append(name)
            rid = self.ramps.index(name)
            mk = m & (pick == k)
            self.ramp[mk] = rid; self.lvl[mk] = lvl[mk]; self.a[mk] = 255
        self._recolour(m)

    def _recolour(self, m):
        if not m.any(): return
        b = np.tile(BAYER, (S // 4, S // 4))
        lv = self.lvl
        idx = np.floor(lv + (b - 0.5) * 0.9 + 0.5).astype(int)
        for rid, name in enumerate(self.ramps):
            r = np.array(RAMPS[name], np.uint8)
            mk = m & (self.ramp == rid) & (lv >= 0)
            self.rgb[mk] = r[np.clip(idx[mk], 0, len(r) - 1)]

    def ground_shadow(self, alpha=70):
        m = self.a == 255
        sh = np.roll(np.roll(m, 2, 0), 2, 1) & ~m
        self.rgb[sh] = SHADOW; self.a[sh] = alpha

    def image(self):
        return Image.fromarray(np.dstack([self.rgb, self.a]), 'RGBA')

# ---------------------------------------------------------------- guns

# Each gun: total length in px and segments along its axis (from butt), each
# (start, end, half-width, ramp, shape); 'mag'/'grip' hang off the side; 'optic' sits on top.
GUNS = {
    'sv47': dict(L=67, segs=[(0, 15, 2.4, 'wood', 'sq'), (15, 31, 2.0, 'gunmetal', 'sq'), (31, 43, 2.4, 'wood', 'sq'),
                             (43, 60, 1.0, 'gunmetal', 'sq'), (59, 63, 0.7, 'gunmetal', 'sq'), (64, 66, 2.1, 'gunmetal', 'rd')]),
}

def gun_parts(gid, butt, ang, scale=1.0):
    g = GUNS[gid]; parts = []
    ca, sa = math.cos(ang), math.sin(ang)
    P = lambda s, o=0.0: (butt[0] + ca * s * scale - sa * o, butt[1] + sa * s * scale + ca * o)
    if g.get('mag') and g['mag'][4:5] == ('side',):
        at, w, ln, tilt = g['mag']
        a2 = ang + math.pi / 2 + tilt
        p0 = P(at); parts.append(capsule(p0, (p0[0] + math.cos(a2) * ln * scale, p0[1] + math.sin(a2) * ln * scale), w / 2, w / 2, 'gunmetal', square=True))
    for (s0, s1, hw, mat, shp) in g['segs']:
        parts.append(capsule(P(s0), P(s1), hw, hw, mat, shade=0.12 if mat == 'wood' else 0.0, square=(shp == 'sq')))
    return parts

# ---------------------------------------------------------------- the body

def lerp(a, b, t): return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)

# Idle pose measured off the existing sheets (sheet space: chest faces +x, aim line runs at 40°).
IDLE = dict(
    torso=((68.5, 82), 11.5, 25, math.radians(4)),
    head=((71, 79.5), math.radians(45)),
    armA=[(73, 64), (88, 84), (102, 103)],     # support arm (the top shoulder)
    armB=[(70, 99), (76, 101), (81, 95)],      # trigger arm (the bottom shoulder)
    gun=((68, 85), math.atan2(32, 56), 1.0),
    order=['torso', 'armB', 'head', 'armA'],
    props=[], legs=None, nv='up',
)

def pose(**kw):
    p = dict(IDLE); p.update(kw); return p

def body_parts(kind, P, mat, seed=0, body_mat=None):
    """Parts a layer of this kind draws for pose P, in drawing order."""
    out = []; body_mat = body_mat or mat
    (tc, rx, ry, ta) = P['torso']
    grow = {'skin': 0, 'top': 1.0, 'armor': 0, 'rig': 0}.get(kind, 0)
    def arm(ch, r_sh, r_wr, sleeve):
        a, e, h = ch
        # sleeve stops a little short of the wrist
        wr = lerp(e, h, 0.82) if sleeve else h
        return [union(capsule(a, e, r_sh, (r_sh + r_wr) / 2, mat, seed), capsule(e, wr, (r_sh + r_wr) / 2, r_wr, mat, seed + 1))]
    for name in P['order']:
        if name == 'torso' and kind in ('skin', 'top'):
            out.append(ellipse(tc, rx + grow, ry + grow, ta, body_mat if kind == 'top' else mat, seed, dome=0.9))
        elif name in ('armA', 'armB') and kind in ('skin', 'top'):
            if P.get(name) is None: continue
            out += arm(P[name], 4.6 if kind == 'top' else 3.6, 3.9 if kind == 'top' else 3.1, kind == 'top')
        elif name == 'head' and kind == 'skin':
            hc, ha = P['head']
            out.append(rbox(hc, 12, 12, ha, mat, rr=3.5, seed=seed, bevel=4))
    if kind == 'glove':
        for name in ('armB', 'armA'):
            if P.get(name) is None: continue
            h = P[name][2]; e = P[name][1]
            ang = math.atan2(h[1] - e[1], h[0] - e[0])
            out.append(ellipse(h, 4.2, 3.6, ang, mat, seed))
    if kind == 'helm':
        hc, ha = P['head']
        c = (hc[0] + 0.5, hc[1] + 1.5)
        out.append(rbox((c[0] + 7, c[1] - 10), 5, 4, 0, 'black', rr=1.2))      # ear pieces / rails
        out.append(rbox((c[0] + 7, c[1] + 10), 5, 4, 0, 'black', rr=1.2))
        out.append(ellipse(c, 10.5, 11.5, 0, mat, seed, dome=0.85))
        for dx in (-4.5, 1.5):                                                  # straps / bands over the shell
            out.append(rbox((c[0] + dx, c[1]), 2.2, 20, 0, 'mc_green', rr=1, shade=-0.15))
    if kind == 'armor':
        ca, sa = math.cos(ta), math.sin(ta)
        at = lambda dx, dy: (tc[0] + dx * ca - dy * sa, tc[1] + dx * sa + dy * ca)
        out.append(rbox(at(-2, -19), 10, 6, ta, mat, rr=1.5, seed=seed + 1))   # shoulder straps
        out.append(rbox(at(-2, 19), 10, 6, ta, mat, rr=1.5, seed=seed + 2))
        out.append(rbox(at(1, 1), 24, 36, ta, mat, rr=2.5, seed=seed))         # carrier
        gap = rbox(at(-6, 1), 4, 26, ta, 'black', rr=1); gap.hole = True; out.append(gap)   # gap between the plates (see-through)
        for dy in (-10, 0, 10):
            out.append(rbox(at(14, dy), 7, 9, ta, mat, rr=1.5, seed=seed + 5 + dy))   # mag pouches on the front
    if kind == 'pack':
        ca, sa = math.cos(ta), math.sin(ta)
        at = lambda dx, dy: (tc[0] + dx * ca - dy * sa, tc[1] + dx * sa + dy * ca)
        out.append(rbox(at(-15, 0), 14, 25, ta, mat, rr=2.5, seed=seed))
        out.append(rbox(at(-15.5, 0), 8, 15, ta, mat, rr=1.5, seed=seed + 2, shade=-0.08))
    return out

def leg_parts(kind, L, mat, seed=0):
    """Legs-row parts: L = dict(pelvis=(c, rx, ry, ang), legA=[hip, knee, foot], legB=[...])."""
    out = []
    if kind == 'pants':
        c, rx, ry, a = L['pelvis']
        for nm in ('legB', 'legA'):
            hp, kn, ft = L[nm]
            out += [capsule(hp, kn, 5.2, 4.6, mat, seed), capsule(kn, ft, 4.6, 4.0, mat, seed + 2)]
        out.append(ellipse(c, rx, ry, a, mat, seed))
    if kind == 'boot':
        for nm in ('legB', 'legA'):
            hp, kn, ft = L[nm]
            ang = math.atan2(ft[1] - kn[1], ft[0] - kn[0])
            out.append(capsule(ft, (ft[0] + math.cos(ang) * 4, ft[1] + math.sin(ang) * 4), 3.6, 3.4, mat, seed))
    return out

# ---------------------------------------------------------------- props (knife, hatchet, NV, radio, picks)

def prop_parts(P):
    out = []
    for kind, pos, ang in P.get('props', []):
        ca, sa = math.cos(ang), math.sin(ang)
        Q = lambda s, o=0: (pos[0] + ca * s - sa * o, pos[1] + sa * s + ca * o)
        if kind == 'knife':
            out += [capsule(Q(-4), Q(2), 1.7, 1.7, 'black', square=True), capsule(Q(2), Q(13), 1.5, 0.6, 'steel', square=True)]
        elif kind == 'hatchet':
            out += [capsule(Q(-5), Q(15), 1.6, 1.6, 'wood', square=True), rbox(Q(14, 3.5), 5, 8, ang, 'steel', rr=1.2)]
        elif kind == 'radio':
            out += [rbox(pos, 5, 8, ang, 'radio', rr=1.2), capsule(Q(0, -4), Q(0, -9), 0.8, 0.8, 'black')]
        elif kind == 'pick':
            out += [capsule(Q(0), Q(7), 0.7, 0.5, 'steel', square=True)]
        elif kind == 'mag':
            out += [capsule(Q(0), Q(7), 2.0, 2.0, 'gunmetal', square=True)]
    return out

def nv_parts(P):
    hc, ha = P['head']
    st = P.get('nv', 'up')
    face = math.atan2(0.2, 1.0)  # the face looks along +x in sheet space
    if st == 'up':     # goggles folded up on the helmet front (top-down: a short block on the crown)
        c = (hc[0] + 4, hc[1] + 1); return [rbox(c, 6, 9, 0, 'nvg', rr=1.5)]
    if st == 'mid':
        c = (hc[0] + 8, hc[1] + 1); return [rbox(c, 6, 10, 0, 'nvg', rr=1.5)]
    # down: tubes in front of the eyes
    c = (hc[0] + 10, hc[1] + 1)
    return [rbox(c, 6, 10, 0, 'nvg', rr=1.5), ellipse((c[0] + 3.5, c[1] - 2.6), 1.8, 1.8, 0, 'lens'), ellipse((c[0] + 3.5, c[1] + 2.6), 1.8, 1.8, 0, 'lens')]

# ---------------------------------------------------------------- action poses

def rot(p, c, a):
    ca, sa = math.cos(a), math.sin(a); dx, dy = p[0] - c[0], p[1] - c[1]
    return (c[0] + dx * ca - dy * sa, c[1] + dx * sa + dy * ca)

SLUNG = ((50, 106), math.radians(-62), 1.0)   # slung on the back: only stock and muzzle show past the body   # gun let hang on its sling across the chest

def ACT():
    A = {}
    # melee: knife slash (gun slung, right hand sweeps across)
    for i, (h, e, ka) in enumerate([((70, 108), (62, 104), 1.9), ((92, 104), (78, 106), 0.6), ((106, 88), (88, 98), -0.2), ((98, 72), (86, 86), -0.9)]):
        A[f'knife{i+1}'] = pose(gun=SLUNG, armB=[(70, 99), e, h], armA=[(73, 64), (82, 72), (86, 76)],
                                order=['torso', 'head', 'armA', 'armB'], props=[('knife', h, ka)])
    # melee: hatchet overhead chop
    for i, (h, e, ka) in enumerate([((60, 112), (60, 106), 2.6), ((88, 110), (76, 108), 1.0), ((108, 94), (90, 100), 0.1), ((102, 80), (88, 90), -0.6)]):
        A[f'hatchet{i+1}'] = pose(gun=SLUNG, armB=[(70, 99), e, h], armA=[(73, 64), (82, 72), (86, 76)],
                                  order=['torso', 'head', 'armA', 'armB'], props=[('hatchet', h, ka)])
    # rifle-butt strike: gun swings round so the stock leads
    for i, (bt, ga) in enumerate([((80, 96), 2.6), ((96, 92), 3.3), ((88, 92), 2.9)]):
        tip = (bt[0] + math.cos(ga) * 64, bt[1] + math.sin(ga) * 64)
        A[f'butt{i+1}'] = pose(gun=(bt, ga, 1.0), armB=[(70, 99), (78, 102), lerp(bt, tip, 0.22)], armA=[(73, 64), (72, 72), lerp(bt, tip, 0.55)])
    # door kick upper: brace, gun pulled in tight
    for i, k in enumerate([0.0, 0.6, 1.0]):
        A[f'kick{i+1}'] = pose(torso=((68.5 - 3 * k, 82), 11.5, 25, math.radians(4 - 10 * k)), gun=((62 - 3 * k, 84), math.atan2(32, 56) - 0.35 * k, 1.0),
                               armA=[(72, 64), (86, 80), (96 - 4 * k, 94 - 6 * k)], armB=[(70, 99), (74, 100), (77 - 3 * k, 93 - 1 * k)])
    # gun raised against a wall (high ready): gun pulled back and tipped up, so it shortens from above
    for i, k in enumerate([0.35, 0.7, 1.0]):
        A[f'wall{i+1}'] = pose(gun=((68 - 2 * k, 85 - 4 * k), math.atan2(32, 56) - 0.25 * k, 1.0 - 0.45 * k),
                               armA=[(73, 64), (84 - 4 * k, 80 - 6 * k), (102 - 18 * k, 103 - 18 * k)], armB=[(70, 99), (75, 99), (81 - 3 * k, 95 - 4 * k)])
    # NV flip: support hand to the helmet, goggles swing down
    for i, (st, hk) in enumerate([('up', 0.5), ('mid', 1.0), ('down', 1.0), ('down', 0.4)]):
        h = lerp((102, 103), (79, 74), hk)
        A[f'nv{i+1}'] = pose(nv=st, armA=[(73, 64), lerp((88, 84), (84, 64), hk), h], order=['torso', 'armB', 'head', 'armA'])
    # mag check: support hand drops to the mag, tips it out, slides it back
    mg = (88, 96)
    for i, (h, out) in enumerate([((90, 100), False), ((90, 106), True), ((88, 99), False)]):
        A[f'magchk{i+1}'] = pose(armA=[(73, 64), (82, 88), h], props=[('mag', (h[0] - 1, h[1] - 2), math.radians(115))] if out else [])
    # pump / bolt: support hand slides back then forward; trigger hand to the bolt for bolt guns
    for i, k in enumerate([0.6, 1.0, 0.3]):
        A[f'pump{i+1}'] = pose(armA=[(73, 64), (84, 82), lerp((102, 103), (92, 97), k)])
        A[f'bolt{i+1}'] = pose(armB=[(70, 99), (78, 101), lerp((81, 95), (86, 90), k)])
    # fire-mode switch: thumb to the selector (small hand shift + slight cant)
    for i, k in enumerate([0.6, 1.0]):
        A[f'mode{i+1}'] = pose(armB=[(70, 99), (77, 99), lerp((81, 95), (84, 92), k)], gun=((68, 85), math.atan2(32, 56) + 0.05 * k, 1.0))
    # weapon swap: long gun goes down onto the sling, hand to the holster, pistol comes up
    A['swap1'] = pose(gun=((66, 88), math.atan2(32, 56) + 0.55, 1.0), armA=[(73, 64), (82, 82), (88, 104)], armB=[(70, 99), (76, 102), (78, 100)])
    A['swap2'] = pose(gun=SLUNG, armA=[(73, 64), (80, 74), (84, 82)], armB=[(70, 99), (64, 106), (60, 106)])
    A['swap3'] = pose(gun=SLUNG, armA=[(73, 64), (82, 80), (90, 90)], armB=[(70, 99), (78, 104), (88, 100)])
    # searching: kneel, gun slung, both hands forward rummaging
    for i, (ha, hb) in enumerate([((100, 76), (98, 96)), ((94, 82), (104, 92)), ((102, 80), (96, 100)), ((96, 74), (102, 98))]):
        A[f'search{i+1}'] = pose(gun=SLUNG, armA=[(73, 64), lerp((73, 64), ha, 0.5), ha], armB=[(70, 99), lerp((70, 99), hb, 0.5), hb], order=['torso', 'head', 'armA', 'armB'])
    # lockpicking: crouched at the lock, picks in both hands
    for i, w in enumerate([0, 1, 2]):
        j = (-1.2, 0.0, 1.2)[w]
        A[f'pick{i+1}'] = pose(gun=SLUNG, armA=[(73, 64), (86, 76), (96, 84 + j)], armB=[(70, 99), (86, 96), (96, 90 - j)], order=['torso', 'head', 'armA', 'armB'],
                               props=[('pick', (96, 84 + j), 0.4), ('pick', (96, 90 - j), -0.3)])
    # extract: radio to the head, then the arm goes up to wave the helicopter in
    A['radio1'] = pose(gun=((66, 88), math.atan2(32, 56) + 0.45, 1.0), armA=[(73, 64), (80, 66), (80, 72)], armB=[(70, 99), (78, 102), (84, 98)], props=[('radio', (82, 70), 0.3)], order=['torso', 'armB', 'head', 'armA'])
    A['radio2'] = pose(gun=((66, 88), math.atan2(32, 56) + 0.45, 1.0), armA=[(73, 64), (82, 70), (78, 76)], armB=[(70, 99), (78, 102), (84, 98)], props=[('radio', (79, 73), 0.6)], order=['torso', 'armB', 'head', 'armA'])
    A['wave1'] = pose(gun=((66, 88), math.atan2(32, 56) + 0.45, 1.0), armA=[(73, 64), (74, 52), (80, 42)], armB=[(70, 99), (78, 102), (84, 98)])
    A['wave2'] = pose(gun=((66, 88), math.atan2(32, 56) + 0.45, 1.0), armA=[(73, 64), (80, 54), (92, 48)], armB=[(70, 99), (78, 102), (84, 98)])
    return A

# Legs for the door kick (legs row frames): the kicking leg drives forward.
STAND_LEGS = dict(pelvis=((68.5, 80), 4.5, 17, 0), legA=[(70, 71), (82, 71), (96, 71)], legB=[(67, 89), (69, 89), (71, 89)])
def KICK_LEGS():
    out = {}
    for i, (kn, ft) in enumerate([((80, 72), (78, 76)), ((88, 72), (104, 72)), ((84, 72), (94, 74))]):
        out[f'kickleg{i+1}'] = dict(pelvis=((68.5, 80), 4.5, 17, 0), legA=[(70, 71), kn, ft], legB=[(67, 89), (66, 90), (63, 91)])
    return out

# ---------------------------------------------------------------- layers

# layer id -> (kind, material, ground-shadow alpha)
LAYERS = {
    'skin1': ('skin', 'skin1', 70), 'skin0': ('skin', 'skin0', 70),
    'shirt_2': ('top', 'multicam', 0, 'khaki'), 'jacket_6': ('top', 'urban', 0),
    'glove_2': ('glove', 'multicam', 0), 'glove_0': ('glove', 'olive', 0),
    'pants_2': ('pants', 'multicam', 0), 'boot1': ('boot', 'black', 0),
    'hw_highcut_2': ('helm', 'multicam', 80), 'arm_carrier_2': ('armor', 'multicam', 0),
    'pk_assault_2': ('pack', 'multicam', 0),
    'wpn_sv47': ('wpn', 'sv47', 0), 'nvg': ('nvg', 'nvg', 80), 'props': ('props', None, 0),
}

def render_layer(lid, P=None, legs=None):
    kind, mat, sh = LAYERS[lid][:3]; bmat = LAYERS[lid][3] if len(LAYERS[lid]) > 3 else None
    cv = Canvas()
    seed = sum(map(ord, lid))
    if legs is not None:
        if kind in ('pants', 'boot'):
            for p in leg_parts(kind, legs, mat, seed): cv.paint(p)
        return cv.image()
    if kind == 'wpn':
        bt, ga, sc = P['gun']
        for p in gun_parts(mat, bt, ga, sc): cv.paint(p)
        if P['gun'] is SLUNG:   # hidden under the body and pack
            (tc, rx, ry, ta) = P['torso']
            body = ellipse(tc, rx + 4, ry + 1, ta, 'black').mask | rbox((tc[0] - 15, tc[1] + 1), 16, 27, ta, 'black').mask
            cv.a[body] = 0
    elif kind == 'nvg':
        for p in nv_parts(P): cv.paint(p)
    elif kind == 'props':
        for p in prop_parts(P): cv.paint(p)
    else:
        for p in body_parts(kind, P, mat, seed, bmat): cv.paint(p)
    if sh: cv.ground_shadow(sh)
    return cv.image()

def compose(P, lids, legs=None):
    out = Image.new('RGBA', (S, S))
    for l in lids:
        out.alpha_composite(render_layer(l, P=P, legs=legs))
    return out

# ---------------------------------------------------------------- CLI

def samples(outdir):
    os.makedirs(outdir, exist_ok=True)
    look = ['skin1', 'shirt_2', 'arm_carrier_2', 'pk_assault_2', 'wpn_sv47', 'props', 'glove_2', 'hw_highcut_2', 'nvg']
    look0 = [l for l in look if l != 'nvg']
    A = ACT()
    def tile(img, bg=(70, 80, 60, 255)):
        t = Image.new('RGBA', (S, S), bg); t.alpha_composite(img); return t.crop((20, 20, 140, 140))
    # 1) idle: original vs this generator, same gear
    orig = Image.new('RGBA', (S, S))
    for l in ['skin1', 'shirt_2', 'arm_carrier_2', 'pk_assault_2', 'wpn_sv47', 'glove_2', 'hw_highcut_2']:
        orig.alpha_composite(Image.open(os.path.join(WEAR, l + '.png')).crop((0, 0, S, S)))
    rows = [('idle', [tile(orig), tile(compose(IDLE, look0))])]
    groups = [['knife1', 'knife2', 'knife3', 'knife4'], ['butt1', 'butt2', 'butt3', 'kick2'], ['nv1', 'nv2', 'nv3', 'nv4'],
              ['magchk1', 'magchk2', 'wall2', 'wall3']]
    for g in groups: rows.append((g[0], [tile(compose(A[n], look)) for n in g]))
    leg_look = ['pants_2', 'boot1']
    KL = KICK_LEGS()
    kick = []
    for i in (1, 2, 3):
        im = compose(None, leg_look, legs=KL[f'kickleg{i}']); im.alpha_composite(compose(A[f'kick{i}'], look)); kick.append(tile(im))
    rows.append(('kick', kick))
    sc = 3; W = max(len(r[1]) for r in rows) * 120 * sc
    sheet = Image.new('RGBA', (W, len(rows) * 120 * sc), (40, 46, 36, 255))
    for j, (_, ts) in enumerate(rows):
        for i, t in enumerate(ts): sheet.paste(t.resize((120 * sc, 120 * sc), Image.NEAREST), (i * 120 * sc, j * 120 * sc))
    sheet.save(os.path.join(outdir, 'anim_samples.png'))
    return sheet

if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else 'samples'
    if cmd == 'samples':
        samples(sys.argv[2] if len(sys.argv) > 2 else '/home/claude/scratch')
