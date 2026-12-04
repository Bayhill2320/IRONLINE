"""IRONLINE character frame generator (rebuilt for 0.6.8; the original anim.py was lost).

Draws the top-down 160 px character frames layer by layer, in the same style as the
existing sheets in public/assets/img/wear/: 7-step colour ramps with checkerboard
dithering, light from the upper left, a 1 px dark outline round every part, and a
soft 2 px ground shadow under skin and headwear.

Sheet layout (one PNG per layer, 18 frames per row, 160 px each):
  row 0  upper body  (UPPER_NAMES, same order as src/game/rig.ts)
  row 1  legs        (LEG_NAMES)
  row 2  full body   (FULL_NAMES: prone, dead, clamber, going prone)
  rows 3-5 actions   (ACT_NAMES)
  row 6  extra legs  (LEGX_NAMES: door kick, half-crouch)

Usage (from the repo root, Python 3 + numpy + Pillow):
  python3 tools/anim.py                    # redraw every layer sheet + layers.json (~1 min)
  python3 tools/anim.py all wpn_rk74 ...   # redraw only the named layers
New clothing or gear: add a ramp (RAMPS/CAMO) and a line in LAYERS, then list it in
LAYERS in src/game/wear.ts. New gun: add it to GUNS (segments along the barrel).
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
    'skin0': R('3a1812', '552419', '8e442b', 'b8764e', 'd6a07a', 'e5b48d', 'f4e2d2'),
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
    'woodland_g': R('141a10', '232c1c', '344126', '4c5b35', '617444', '758856', '8b9f69'),
    'wl_brown': R('1b110e', '2e1f18', '452e21', '5f452e', '79593a', '8e6c4c', 'a7815d'),
    'wl_tan': R('31271f', '514335', '796648', 'a59368', 'bdb090', 'd3ccbb', 'eeebe5'),
    'wl_black': R('080908', '0f0f0e', '161714', '1f201b', '2a2c26', '353730', '42433b'),
    'fl_green': R('131a0f', '1a2114', '28311b', '334123', '4b5932', '60743e', '748851'),
    'fl_brown': R('1b120e', '2d1f18', '432f21', '5d462e', '77593a', '8b6c4c', 'a07e5c'),
    'fl_khaki': R('222419', '383c2b', '56583c', '7b7b53', '999969', 'abab8a', 'c2c2ab'),
    'fl_black': R('0e0f0d', '151612', '1e1f19', '292b23', '33362c', '3f4236', '4b4f41'),
    'fn_g': R('080c07', '101a10', '1e2a19', '293922', '425537', '507440', '638852'),
    'fn_d': R('080c07', '0e140d', '151e12', '1d2c1a', '2a4124', '35462d', '3e5b32'),
    'c_gray': R('1f2020', '353536', '4c4d4f', '696c6e', '848689', '9fa1a2', 'bdbebf'),
    'c_black': R('0b0b0c', '131314', '1b1c1d', '252829', '323536', '3f4243', '4c5052'),
    'c_od': R('191c13', '2b2f20', '41462d', '5e613e', '777a4f', '8c9063', 'a1a57c'),
    'c_brown': R('1a0d0c', '2b1814', '422519', '5c3923', '754a2d', '895c3e', 'a36e4a'),
    'jeans': R('11161e', '1d2532', '28344a', '384967', '476083', '5b7799', '7591ac'),
    'c_black2': R('0a0b0b', '111212', '191a1b', '222526', '2e3133', '3a3e3f', '474c4d'),
    'boot_brown': R('261c16', '3c2d24', '594432', '7c6445', '9b7d57', 'ab9578', 'c0af98'),
    'boot_black': R('0e0e0f', '131314', '1b1c1e', '25282a', '323537', '3f4245', '4c5153'),
    'pouch_tan': R('241c16', '342a21', '4e3f2e', '6c5c40', '887451', '9e8a68', 'b5a283'),
    'red': R('3a0e0b', '7c1f1a', 'ad3624', 'd34932', 'e8704f', 'f29a7a', 'fbc4ae'),
    'ch_green': R('161d12', '222c1c', '33402a', '4b5b35', '607444', '708752', '859a66'),
    'ch_gray': R('1a1b1a', '2d2e2d', '434543', '595e59', '707670', '878c86', '9ea39c'),
    'shemagh': R('261e18', '392d25', '604f3e', '8e7855', 'b6a886', 'd2c9b4', 'edeae3'),
    'mask': R('0d0e0e', '151616', '1e201f', '2a2d2b', '383b39', '464947', '5d5f58'),
    'beanie': R('0a0a0b', '111112', '1d1d1e', '292b2c', '393c3d', '4a4d4e', '5b5e5f'),
    'cap_black': R('0b0d0b', '111212', '1e1f21', '292c2e', '373a3c', '44484a', '52575a'),
    'hood': R('1b1f24', '2c3036', '3e464f', '57616d', '6d7c89', '89959e', 'a7b0b6'),
    'steel_g': R('161a16', '1d211c', '2c3227', '414938', '5d654e', '717c6b', '8c957a'),
    'rust': R('230e0b', '3b1b13', '5a2a17', '7d4320', '9e5529', 'b56b3c', 'c78357'),
    'burlap': R('16100d', '29211c', '44392f', '655642', '8c7d5c', 'a79979', 'bbb29e'),
    'ruck_g': R('171c13', '272f20', '3b462c', '55613d', '6c7b4d', '829062', '9b9975'),
    'ruck_k': R('1f1a15', '302d20', '3f3a29', '524b35', '635b44', '766e51', '9b9975'),
    'fde': R('2a2218', '3d3026', '5b4833', '7f6a47', '9e855a', 'ae9c7c', 'c3b59d'),
    'poly': R('141516', '171819', '202324', '2d3133', '3b4042', '4a4f51', '595f62'),
    'mx': R('1a1b1d', '25282b', '33383c', '42484d', '52595e', '636b70', '747c82'),
    'warden_g': R('0c0d0e', '161717', '1f2221', '292d28', '393f38', '4a5148', '5b6259'),
    'lens_c': R('0b2b28', '10423d', '166158', '1e7d72', '26968a', '4fbcae', '8adcd0'),
    'walnut': R('24120c', '3a1d12', '56301c', '74442a', '8f5a38', 'a66e47', 'bb845a'),
    'stainless': R('2e3032', '4a4d50', '6b6f73', '8d9196', 'acb0b4', 'c8cbce', 'e2e4e6'),
    'skin2': R('291512', '45271f', '693b28', '925b38', 'b67246', 'be9071', 'd0ae97'),
    'skin3': R('1a0e0c', '2c1914', '43261a', '5e3a24', '784b2f', '8b5d3f', 'a6704c'),
}
# Camo = several ramps picked by a noise field (scale in px, thresholds).
CAMO = {
    'multicam': (['tan', 'mc_green', 'mc_light', 'leather'], 5.0, [0.46, 0.62, 0.78]),
    'urban': (['gray', 'gray_l', 'black'], 4.5, [0.5, 0.78]),
    'woodland': (['woodland_g', 'wl_brown', 'wl_tan', 'wl_black'], 5.0, [0.42, 0.66, 0.85]),
    'flecktarn': (['fl_khaki', 'fl_green', 'fl_brown', 'fl_black'], 2.4, [0.36, 0.62, 0.84]),
    'ruck': (['ruck_k', 'ruck_g'], 5.0, [0.5]),
    'flannel': (['fn_g', 'fn_d'], 3.0, None),     # checked shirt, not a noise camo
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
        if p.mat == 'flannel':
            pick = ((np.floor(p.u / 3) + np.floor(p.v / 3)) % 2).astype(int)
        elif p.mat in CAMO:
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

# Guns are drawn along their axis from the butt. Each segment: (start, end, half-width, ramp, shape[, tag]).
# shape 'sq' = squared ends, 'rd' = rounded. Tag 'fore' slides with the pump; 'lens' marks a scope lens dot.
# 'off' = how far ahead of the shoulder the butt sits (pistols are held out in the hands).
GUNS = {
    'sv47': dict(segs=[(0, 15, 2.4, 'wood', 'sq'), (15, 31, 2.0, 'gunmetal', 'sq'), (31, 43, 2.4, 'wood', 'sq'),
                       (43, 60, 1.0, 'gunmetal', 'sq'), (59, 63, 0.7, 'gunmetal', 'sq'), (64, 66, 2.1, 'gunmetal', 'rd')]),
    'hx4': dict(segs=[(0, 10, 2.2, 'fde', 'sq'), (10, 30, 2.1, 'poly', 'sq'), (30, 47, 2.6, 'poly', 'sq'),
                      (47, 60, 1.0, 'poly', 'sq'), (60, 66, 1.9, 'poly', 'sq')]),
    'm12': dict(segs=[(0, 16, 1.6, 'gunmetal', 'sq'), (16, 30, 2.3, 'gunmetal', 'sq'), (30, 70, 1.1, 'gunmetal', 'sq'),
                      (38, 47, 2.0, 'gunmetal', 'sq', 'fore')]),
    'mx9s': dict(segs=[(2, 30, 2.6, 'mx', 'sq'), (30, 52, 3.0, 'mx', 'rd')]),
    'p19': dict(off=11, segs=[(0, 21, 2.6, 'gunmetal', 'sq')]),
    'warden': dict(segs=[(0, 20, 2.6, 'warden_g', 'sq'), (20, 42, 2.2, 'warden_g', 'sq'), (42, 62, 1.6, 'warden_g', 'sq'),
                         (62, 74, 2.6, 'warden_g', 'sq'), (23, 44, 2.6, 'black', 'rd'), (34, 36, 1.3, 'lens_c', 'sq')]),
    # 0.6.8: the four guns that used to borrow another gun's look
    'rk74': dict(segs=[(0, 14, 2.4, 'poly', 'sq'), (14, 36, 3.1, 'gunmetal', 'sq'), (36, 50, 2.7, 'poly', 'sq'),
                       (50, 69, 1.4, 'gunmetal', 'sq'), (69, 74, 2.0, 'gunmetal', 'sq'), (20, 30, 3.4, 'fde', 'sq', 'box'),
                       (18, 34, 1.2, 'gunmetal', 'sq')]),
    'k98m': dict(   # Kestrel bolt rifle
        segs=[(0, 30, 2.5, 'walnut', 'sq'), (30, 72, 1.2, 'gunmetal', 'sq'), (22, 46, 2.3, 'black', 'rd'),
                          (34, 36, 1.2, 'lens_c', 'sq'), (30, 33, 1.0, 'stainless', 'sq', 'bolt')]),
    'sa12': dict(segs=[(0, 15, 2.2, 'poly', 'sq'), (15, 33, 2.6, 'fde', 'sq'), (33, 63, 1.6, 'gunmetal', 'sq'),
                       (34, 46, 2.1, 'poly', 'sq'), (62, 65, 1.9, 'gunmetal', 'sq')]),
    'r6': dict(off=11, segs=[(0, 6, 2.2, 'walnut', 'sq'), (6, 12, 3.3, 'stainless', 'rd'), (12, 25, 1.3, 'stainless', 'sq')]),
}
PISTOLS = {'p19', 'r6'}

def gun_parts(gid, butt, ang, scale=1.0, pump=0.0, bolt=0.0):
    g = GUNS[gid]; parts = []
    off = g.get('off', 0)
    ca, sa = math.cos(ang), math.sin(ang)
    P = lambda s, o=0.0: (butt[0] + ca * (s + off) * scale - sa * o, butt[1] + sa * (s + off) * scale + ca * o)
    for seg in g['segs']:
        s0, s1, hw, mat, shp = seg[:5]; tag = seg[5] if len(seg) > 5 else ''
        lat = 0.0
        if tag == 'fore': s0 -= 5 * pump; s1 -= 5 * pump
        if tag == 'box': lat = -3.2          # ammo box hangs off the left side
        if tag == 'bolt': lat = 3.2 + 1.5 * bolt; s0 -= 3 * bolt; s1 -= 3 * bolt
        parts.append(capsule(P(s0, lat), P(s1, lat), hw, hw, mat, shade=0.12 if mat in ('wood', 'walnut', 'fde') else 0.0, square=(shp == 'sq')))
    return parts

# ---------------------------------------------------------------- poses

def lerp(a, b, t): return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
def add(a, dx, dy): return (a[0] + dx, a[1] + dy)

AIM = math.atan2(32, 56)
SLUNG = 'slung'                              # long gun on the back (pistol: in its holster)
DOWN = ((76, 52), math.radians(86), 1.0)     # long gun hanging in the trigger hand, muzzle down

IDLE = dict(
    torso=((68.5, 82), 11.5, 25, math.radians(4)),
    head=((71, 79.5), math.radians(45)), face=0.0,
    armA=[(73, 64), (88, 84), (102, 103)],     # support arm (top shoulder)
    armB=[(70, 99), (76, 101), (81, 95)],      # trigger arm (bottom shoulder)
    gun=((68, 85), AIM, 1.0),
    order=['torso', 'armB', 'head', 'armA'],
    props=[], legs=None, nv=None, pump=0.0, bolt=0.0,
)

def pose(base=None, **kw):
    p = dict(base or IDLE); p.update(kw); return p

def shifted(P, dx, dy):
    """The whole upper body moved (used for crouch, flinch and the half-crouch)."""
    q = dict(P)
    (tc, rx, ry, ta) = P['torso']; q['torso'] = (add(tc, dx, dy), rx, ry, ta)
    q['head'] = (add(P['head'][0], dx, dy), P['head'][1])
    for a in ('armA', 'armB'):
        if P.get(a): q[a] = [add(p, dx, dy) for p in P[a]]
    if isinstance(P['gun'], tuple): q['gun'] = (add(P['gun'][0], dx, dy), P['gun'][1], P['gun'][2])
    q['props'] = [(k, add(p, dx, dy), a) for (k, p, a) in P.get('props', [])]
    return q

def UPPER_POSES():
    U = {}
    U['idle'] = IDLE
    U['crouch'] = shifted(pose(gun=((68, 88), AIM + 0.05, 1.0), armB=[(70, 99), (76, 102), (81, 98)], armA=[(73, 64), (88, 86), (101, 104)]), -8, 0)
    # reload: support hand to the mag, mag out, to the chest pouch, new mag in, slap, charging handle
    rl = [(88, 94), (86, 101), (78, 92), (86, 99), (88, 94), (84, 86)]
    for i, h in enumerate(rl):
        props = [('mag', add(h, -1, -1), math.radians(112))] if i in (1, 2, 3) else []
        U[f'rl{i+1}'] = pose(armA=[(73, 64), lerp((73, 64), h, 0.45), h], props=props, order=['torso', 'armB', 'head', 'armA'])
    # throw: gun lowered in the trigger hand, the other arm winds back and throws
    U['th1'] = pose(gun=DOWN, armA=[(73, 64), (86, 64), (98, 72)], armB=[(70, 99), (56, 100), (46, 94)], order=['torso', 'armB', 'head', 'armA'])
    U['th2'] = pose(gun=DOWN, armA=[(73, 64), (88, 56), (100, 58)], armB=[(70, 99), (86, 94), (100, 84)], order=['torso', 'head', 'armA', 'armB'])
    U['th3'] = pose(gun=DOWN, armA=[(73, 64), (84, 66), (82, 76)], armB=[(70, 99), (82, 94), (82, 86)], order=['torso', 'head', 'armA', 'armB'])
    # meds: gun lowered, both hands working in front of the chest
    U['med1'] = pose(gun=DOWN, armA=[(73, 64), (84, 72), (84, 84)], armB=[(70, 99), (80, 98), (82, 90)], order=['torso', 'head', 'armA', 'armB'])
    U['med2'] = pose(gun=DOWN, armA=[(73, 64), (82, 74), (84, 88)], armB=[(70, 99), (82, 96), (84, 86)], order=['torso', 'head', 'armA', 'armB'])
    # door: support arm pushes forward, gun dips
    U['door'] = pose(gun=((66, 88), AIM + 0.28, 1.0), armA=[(73, 64), (92, 68), (110, 74)], armB=[(70, 99), (76, 103), (79, 98)])
    # flinch: shoved back and twisted
    U['flinch'] = shifted(pose(torso=((68.5, 82), 11.5, 25, math.radians(-8)), gun=((70, 84), AIM - 0.12, 1.0), head=((73, 80), math.radians(35)),
                               armA=[(73, 63), (86, 78), (99, 96)], armB=[(68, 99), (76, 99), (82, 92)]), 4, -1)
    return U

def ACT_POSES():
    A = {}
    blade = dict(gun=SLUNG, order=['torso', 'head', 'armA', 'armB'])
    guard = [(73, 64), (82, 72), (86, 76)]
    # melee: knife slash
    for i, (h, e, ka) in enumerate([((70, 108), (62, 104), 1.9), ((92, 104), (78, 106), 0.6), ((106, 88), (88, 98), -0.2), ((98, 72), (86, 86), -0.9)]):
        A[f'knife{i+1}'] = pose(armB=[(70, 99), e, h], armA=guard, props=[('knife', h, ka)], **blade)
    # melee: hatchet chop
    for i, (h, e, ka) in enumerate([((60, 112), (60, 106), 2.6), ((88, 110), (76, 108), 1.0), ((108, 94), (90, 100), 0.1), ((102, 80), (88, 90), -0.6)]):
        A[f'hatchet{i+1}'] = pose(armB=[(70, 99), e, h], armA=guard, props=[('hatchet', h, ka)], **blade)
    # melee: rifle-butt (stock swings forward)
    for i, (bt, ga) in enumerate([((80, 96), 2.3), ((98, 90), 3.0), ((90, 92), 2.7)]):
        tip = (bt[0] + math.cos(ga) * 64, bt[1] + math.sin(ga) * 64)
        A[f'butt{i+1}'] = pose(gun=(bt, ga, 1.0), armB=[(70, 99), (78, 102), lerp(bt, tip, 0.2)], armA=[(73, 64), (74, 74), lerp(bt, tip, 0.5)])
    # door kick (upper body braces; the kick itself is in the legs)
    for i, k in enumerate([0.0, 0.6, 1.0]):
        A[f'kick{i+1}'] = pose(torso=((68.5 - 3 * k, 82), 11.5, 25, math.radians(4 - 10 * k)), gun=((62 - 3 * k, 84), AIM - 0.35 * k, 1.0),
                               armA=[(72, 64), (86, 80), (96 - 4 * k, 94 - 6 * k)], armB=[(70, 99), (74, 100), (77 - 3 * k, 93 - 1 * k)])
    # gun raised against a wall
    for i, k in enumerate([0.35, 0.7, 1.0]):
        A[f'wall{i+1}'] = pose(gun=((68 - 2 * k, 85 - 4 * k), AIM - 0.25 * k, 1.0 - 0.45 * k),
                               armA=[(73, 64), (84 - 4 * k, 80 - 6 * k), (102 - 18 * k, 103 - 18 * k)], armB=[(70, 99), (75, 99), (81 - 3 * k, 95 - 4 * k)])
    # night vision flip (down; up plays it backwards)
    for i, (st, hk) in enumerate([('up', 0.5), ('mid', 1.0), ('down', 1.0), ('down', 0.4)]):
        A[f'nv{i+1}'] = pose(nv=st, armA=[(73, 64), lerp((88, 84), (84, 64), hk), lerp((102, 103), (79, 74), hk)])
    # weapon swap: long gun down onto the sling / pistol to the holster, hand comes back
    A['swap1'] = pose(gun=((66, 88), AIM + 0.35, 1.0), armA=[(73, 64), (82, 82), (88, 104)], armB=[(70, 99), (76, 102), (78, 100)])
    A['swap2'] = pose(gun=SLUNG, armA=[(73, 64), (80, 74), (84, 82)], armB=[(70, 99), (64, 106), (60, 106)])
    A['swap3'] = pose(gun=SLUNG, armA=[(73, 64), (82, 80), (90, 90)], armB=[(70, 99), (78, 104), (88, 100)])
    # pump: support hand and fore-end slide back and return; bolt: trigger hand works the bolt
    for i, k in enumerate([0.6, 1.0, 0.3]):
        A[f'pump{i+1}'] = pose(pump=k, armA=[(73, 64), (84, 82), lerp((102, 103), (96, 99), k)])
        A[f'bolt{i+1}'] = pose(bolt=k, armB=[(70, 99), (80, 99), lerp((81, 95), (90, 92), k)])
    # fire-mode switch
    for i, k in enumerate([0.6, 1.0]):
        A[f'mode{i+1}'] = pose(armB=[(70, 99), (77, 99), lerp((81, 95), (84, 92), k)], gun=((68, 85), AIM + 0.05 * k, 1.0))
    # mag check
    for i, (h, out) in enumerate([((90, 100), False), ((90, 106), True), ((88, 99), False)]):
        A[f'magchk{i+1}'] = pose(armA=[(73, 64), (82, 88), h], props=[('mag', (h[0] - 1, h[1] - 2), math.radians(115))] if out else [])
    # stand <-> crouch half-way
    A['half'] = shifted(pose(gun=((68, 86), AIM + 0.03, 1.0)), -4, 0)
    # searching loot or a carcass
    for i, (ha, hb) in enumerate([((100, 76), (98, 96)), ((94, 82), (104, 92)), ((102, 80), (96, 100)), ((96, 74), (102, 98))]):
        A[f'search{i+1}'] = shifted(pose(armA=[(73, 64), lerp((73, 64), ha, 0.5), ha], armB=[(70, 99), lerp((70, 99), hb, 0.5), hb], **blade), -8, 0)
    # lockpicking
    for i, j in enumerate((-1.2, 0.0, 1.2)):
        A[f'pick{i+1}'] = shifted(pose(armA=[(73, 64), (86, 76), (96, 84 + j)], armB=[(70, 99), (86, 96), (96, 90 - j)],
                                       props=[('pick', (96, 84 + j), 0.4), ('pick', (96, 90 - j), -0.3)], **blade), -8, 0)
    # extract: radio, then wave the helicopter in
    low = ((66, 88), AIM + 0.3, 1.0); trig = [(70, 99), (78, 102), (84, 98)]
    A['radio1'] = pose(gun=low, armA=[(73, 64), (80, 66), (80, 72)], armB=trig, props=[('radio', (82, 70), 0.3)])
    A['radio2'] = pose(gun=low, armA=[(73, 64), (82, 70), (78, 76)], armB=trig, props=[('radio', (79, 73), 0.6)])
    A['wave1'] = pose(gun=low, armA=[(73, 64), (74, 52), (80, 42)], armB=trig)
    A['wave2'] = pose(gun=low, armA=[(73, 64), (80, 54), (92, 48)], armB=trig)
    return A

ACT_NAMES = ['knife1', 'knife2', 'knife3', 'knife4', 'hatchet1', 'hatchet2', 'hatchet3', 'hatchet4', 'butt1', 'butt2', 'butt3',
             'kick1', 'kick2', 'kick3', 'wall1', 'wall2', 'wall3', 'nv1', 'nv2', 'nv3', 'nv4', 'swap1', 'swap2', 'swap3',
             'pump1', 'pump2', 'pump3', 'bolt1', 'bolt2', 'bolt3', 'mode1', 'mode2', 'magchk1', 'magchk2', 'magchk3', 'half',
             'search1', 'search2', 'search3', 'search4', 'pick1', 'pick2', 'pick3', 'radio1', 'radio2', 'wave1', 'wave2']
UPPER_NAMES = ['idle', 'crouch', 'rl1', 'rl2', 'rl3', 'rl4', 'rl5', 'rl6', 'th1', 'th2', 'th3', 'med1', 'med2', 'door', 'flinch']

# ---------------------------------------------------------------- legs

PELVIS = ((68.5, 80), 4.5, 17, 0.0)
HIP_A, HIP_B = (70, 71), (67, 89)

def legs(fa, fb, ka=None, kb=None, pelvis=PELVIS, ha=HIP_A, hb=HIP_B):
    ka = ka or lerp(ha, fa, 0.5); kb = kb or lerp(hb, fb, 0.5)
    return dict(pelvis=pelvis, legA=[ha, ka, fa], legB=[hb, kb, fb])

def LEG_POSES():
    Lg = {'stand': legs((80, 71), (78, 89))}
    for k in range(6):
        s = math.sin(2 * math.pi * k / 6 + 0.5)
        Lg[f'walk{k}'] = legs((74 + 19 * s, 71), (72 - 19 * s, 89))
        Lg[f'run{k}'] = legs((75 + 28 * s, 71), (73 - 28 * s, 89))
    Lg['crouch'] = legs((92, 73), (52, 91), ka=(88, 71), kb=(80, 92))
    for k in range(4):
        s = math.sin(2 * math.pi * k / 4 + 0.5)
        Lg[f'cwalk{k}'] = legs((90 + 6 * s, 73), (54 - 6 * s, 91), ka=(86 + 6 * s, 71), kb=(78 - 4 * s, 92))
    return Lg

LEG_NAMES = ['stand', 'walk0', 'walk1', 'walk2', 'walk3', 'walk4', 'walk5', 'run0', 'run1', 'run2', 'run3', 'run4', 'run5', 'crouch', 'cwalk0', 'cwalk1', 'cwalk2', 'cwalk3']
LEGX_NAMES = ['kickleg1', 'kickleg2', 'kickleg3', 'halfleg']
def LEGX_POSES():
    return {'kickleg1': legs((84, 73), (66, 90), ka=(86, 71)), 'kickleg2': legs((108, 71), (64, 91), ka=(90, 71)),
            'kickleg3': legs((92, 72), (65, 90), ka=(84, 71)), 'halfleg': legs((86, 72), (62, 90), ka=(82, 71), kb=(76, 91))}

# ---------------------------------------------------------------- full-body frames (prone, dead, clamber, going prone)

def FULL_POSES():
    F = {}
    prone = dict(torso=((88, 82), 12, 22, 0.0), head=((102, 84), math.radians(45)), face=0.0,
                 armA=[(94, 63), (108, 74), (120, 88)], armB=[(92, 101), (100, 100), (102, 92)],
                 gun=((86, 89), 0.0, 1.0), order=['torso', 'armB', 'head', 'armA'], props=[], nv=None, pump=0, bolt=0,
                 legs=dict(pelvis=((74, 82), 5, 13, 0.0), legA=[(74, 73), (52, 66), (32, 60)], legB=[(74, 91), (52, 98), (32, 101)]))
    F['prone'] = prone
    F['dead'] = dict(torso=((84, 85), 22, 14, math.radians(-18)), head=((64, 92), math.radians(20)), face=math.radians(170),
                     armA=[(72, 74), (58, 80), (44, 82)], armB=[(96, 98), (98, 106), (100, 114)],
                     gun=((101, 48), math.radians(-33), 0.7), order=['torso', 'armA', 'armB', 'head'], props=[], nv=None, pump=0, bolt=0,
                     legs=dict(pelvis=((98, 78), 5, 12, math.radians(-30)), legA=[(94, 72), (88, 50), (82, 33)], legB=[(104, 80), (114, 68), (124, 57)]))
    # clamber (aim +x like prone): hands on the wall, legs swing over, land
    low = ((70, 96), 0.25, 1.0)
    F['clamber1'] = pose(prone, torso=((84, 82), 12, 22, 0.0), head=((96, 83), math.radians(45)), armA=[(90, 63), (102, 66), (110, 72)],
                         armB=[(88, 101), (100, 98), (110, 92)], gun=low,
                         legs=dict(pelvis=((76, 82), 5, 14, 0.0), legA=[(76, 73), (66, 72), (58, 72)], legB=[(76, 91), (66, 92), (58, 92)]))
    F['clamber2'] = pose(F['clamber1'], torso=((88, 82), 12, 22, math.radians(-10)),
                         legs=dict(pelvis=((80, 80), 5, 14, math.radians(-40)), legA=[(78, 72), (88, 58), (100, 50)], legB=[(84, 88), (94, 66), (106, 56)]))
    F['clamber3'] = pose(F['clamber1'], torso=((92, 82), 12, 22, math.radians(-4)), head=((102, 83), math.radians(45)),
                         legs=dict(pelvis=((86, 82), 5, 14, 0.0), legA=[(86, 73), (100, 68), (112, 70)], legB=[(86, 91), (98, 92), (108, 94)]))
    F['clamber4'] = pose(F['clamber1'], torso=((94, 82), 12, 22, 0.0), head=((104, 83), math.radians(45)), armA=[(100, 63), (110, 74), (118, 86)],
                         armB=[(98, 101), (106, 100), (110, 92)], gun=((94, 89), 0.0, 1.0),
                         legs=dict(pelvis=((88, 82), 5, 14, 0.0), legA=[(88, 73), (98, 72), (104, 72)], legB=[(88, 91), (94, 92), (98, 92)]))
    # going prone (getting up plays it backwards)
    for i, k in enumerate([0.25, 0.55, 0.8]):
        fx = 64 - 32 * k
        F[f'down{i+1}'] = pose(prone, torso=((80 + 8 * k, 82), 12, 22 - 2 * k, 0.0), head=((92 + 10 * k, 84), math.radians(45)),
                               armA=[(86 + 8 * k, 63), (100 + 8 * k, 74 - 4 * k), (106 + 14 * k, 92 - 4 * k)], armB=[(84 + 8 * k, 101), (94 + 6 * k, 104), (102, 100 - 8 * k)],
                               gun=((80 + 6 * k, 92 - 3 * k), 0.15 * (1 - k), 1.0),
                               legs=dict(pelvis=((72 + 2 * k, 82), 5, 13, 0.0), legA=[(72 + 2 * k, 73), (66 - 14 * k, 70 - 4 * k), (fx, 66 - 6 * k)],
                                         legB=[(72 + 2 * k, 91), (66 - 14 * k, 94 + 4 * k), (fx, 98 + 3 * k)]))
    return F

FULL_NAMES = ['prone', 'dead', 'clamber1', 'clamber2', 'clamber3', 'clamber4', 'down1', 'down2', 'down3']

# ---------------------------------------------------------------- what each layer draws

def _at(tc, ta):
    ca, sa = math.cos(ta), math.sin(ta)
    return lambda dx, dy: (tc[0] + dx * ca - dy * sa, tc[1] + dx * sa + dy * ca)

def arm_parts(ch, r_sh, r_wr, mat, seed, sleeve):
    a, e, h = ch
    wr = lerp(e, h, 0.82) if sleeve else h
    return [union(capsule(a, e, r_sh, (r_sh + r_wr) / 2, mat, seed), capsule(e, wr, (r_sh + r_wr) / 2, r_wr, mat, seed + 1))]

def upper_parts(spec, P, seed):
    kind = spec['kind']; mat = spec.get('mat'); out = []
    (tc, rx, ry, ta) = P['torso']; at = _at(tc, ta)
    hc, ha = P['head']; face = P.get('face', 0.0)
    fc = lambda d, o=0.0: (hc[0] + 0.5 + math.cos(face) * d - math.sin(face) * o, hc[1] + 1.5 + math.sin(face) * d + math.cos(face) * o)
    if kind in ('skin', 'top'):
        top = kind == 'top'
        for name in P['order']:
            if name == 'torso':
                out.append(ellipse(tc, rx + (1 if top else 0), ry + (1 if top else 0), ta, spec.get('body', mat) if top else mat, seed, dome=0.9))
            elif name in ('armA', 'armB') and P.get(name):
                if top and not spec.get('sleeves', True): continue
                out += arm_parts(P[name], 4.6 if top else 3.6, 3.9 if top else 3.1, mat, seed + (7 if name == 'armB' else 0), top)
            elif name == 'head' and not top:
                out.append(rbox(hc, 12, 12, ha, mat, rr=3.5, seed=seed, bevel=4))
    elif kind == 'glove':
        for name in ('armB', 'armA'):
            if not P.get(name): continue
            h, e = P[name][2], P[name][1]
            out.append(ellipse(h, 4.2, 3.6, math.atan2(h[1] - e[1], h[0] - e[0]), mat, seed))
    elif kind == 'armor':
        st = spec['style']
        if st in ('carrier', 'heavy'):
            out.append(rbox(at(-2, -19), 10, 6, ta, mat, rr=1.5, seed=seed + 1)); out.append(rbox(at(-2, 19), 10, 6, ta, mat, rr=1.5, seed=seed + 2))
            out.append(rbox(at(1, 1), 24, 36, ta, mat, rr=2.5, seed=seed))
            gap = rbox(at(-6, 1), 4, 26, ta, 'black', rr=1); gap.hole = True; out.append(gap)
            for dy in (-10, 0, 10): out.append(rbox(at(14, dy), 7, 9, ta, mat, rr=1.5, seed=seed + 5 + dy))
            if st == 'heavy':   # shoulder pads and a collar
                out.append(ellipse(at(-1, -23), 9, 6, ta, mat, seed + 9)); out.append(ellipse(at(-1, 25), 9, 6, ta, mat, seed + 11))
                out.append(rbox(at(-9, 1), 6, 20, ta, mat, rr=2, seed=seed + 13))
        elif st == 'rig':       # open frame: straps round the back, pouches on the front
            out.append(rbox(at(-1, -17), 16, 5, ta, mat, rr=1.5, seed=seed)); out.append(rbox(at(-1, 19), 16, 5, ta, mat, rr=1.5, seed=seed + 1))
            out.append(rbox(at(6, 1), 5, 38, ta, mat, rr=1.5, seed=seed + 2))
            for dy in (-10, 0, 10): out.append(rbox(at(12, dy), 7, 9, ta, mat, rr=1.5, seed=seed + 5 + dy))
        elif st == 'scrap':     # a rusty plate on leather straps
            out.append(rbox(at(-1, -17), 14, 4, ta, 'leather', rr=1.2)); out.append(rbox(at(-1, 19), 14, 4, ta, 'leather', rr=1.2))
            out.append(rbox(at(7, 1), 11, 34, ta, mat, rr=2, seed=seed, bevel=3))
    elif kind == 'chest':
        st = spec['style']
        if st == 'ch0': out.append(rbox(at(19.5, -1.5), 8, 13, ta, 'pouch_tan', rr=1.5))
        if st == 'ch1':
            out.append(capsule(at(-1, -23), at(-14, -36), 0.8, 0.8, 'black'))
            out.append(rbox(at(4, -20), 9, 6, ta, 'nvg', rr=1.5))
        if st == 'ch2':
            out.append(rbox(at(0.5, 14), 12, 6, ta, 'nvg', rr=1.5)); out.append(rbox(at(2.5, 14), 3, 3, ta, 'red', rr=0.5))
        if st == 'ch3':
            out.append(rbox(at(2, 20), 5, 5, ta + 0.78, 'ch_gray', rr=1)); out.append(rbox(at(7, 21), 5, 5, ta + 0.78, 'ch_green', rr=1))
    elif kind == 'pack':
        st = spec['style']
        if st == 'assault':
            out.append(rbox(at(-15, 0), 14, 25, ta, mat, rr=2.5, seed=seed)); out.append(rbox(at(-15.5, 0), 8, 15, ta, mat, rr=1.5, seed=seed + 2, shade=-0.08))
        if st == 'ruck':
            out.append(rbox(at(-16, -14), 8, 9, ta, mat, rr=2, seed=seed + 3)); out.append(rbox(at(-16, 15), 8, 9, ta, mat, rr=2, seed=seed + 4))
            out.append(rbox(at(-17, 0.5), 18, 33, ta, mat, rr=3, seed=seed)); out.append(rbox(at(-19, 0.5), 9, 22, ta, mat, rr=2, seed=seed + 2, shade=-0.06))
        if st == 'sack':
            out.append(ellipse(at(-17, 0.5), 12, 15.5, ta, mat, seed, dome=0.9))
    elif kind == 'head':
        st = spec['style']
        if st == 'highcut':
            out.append(rbox(fc(7, -10), 5, 4, face, 'black', rr=1.2)); out.append(rbox(fc(7, 10), 5, 4, face, 'black', rr=1.2))
            out.append(ellipse(fc(0), 10.5, 11.5, face, mat, seed, dome=0.85))
            for dx in (-4.5, 1.5): out.append(rbox(fc(dx), 2.2, 20, face, 'mc_green', rr=1, shade=-0.15))
        if st == 'beanie': out.append(ellipse(fc(0), 10, 10, face, mat, seed, dome=0.9))
        if st == 'ballcap':
            out.append(rbox(fc(9), 9, 13, face, mat, rr=4, seed=seed + 1, shade=-0.05)); out.append(ellipse(fc(-1), 9.5, 9.5, face, mat, seed, dome=0.9))
        if st == 'boonie':
            out.append(ellipse(fc(0), 14.5, 14.5, face, mat, seed + 1, dome=0.35)); out.append(ellipse(fc(0), 8.5, 8.5, face, mat, seed, dome=0.9))
        if st == 'hood': out.append(ellipse(fc(-1.5), 12.5, 11.5, face, mat, seed, dome=0.9))
        if st == 'steel':
            out.append(ellipse(fc(0), 12.5, 12.5, face, mat, seed, dome=0.3)); out.append(ellipse(fc(0), 10, 10, face, mat, seed + 1, dome=0.95))
        if st == 'headset':
            out.append(capsule(fc(-1, -11), fc(-1, 11), 1.3, 1.3, 'black'))
            out.append(rbox(fc(-1, -12), 6, 4, face, 'black', rr=1.5)); out.append(rbox(fc(-1, 12), 6, 4, face, 'black', rr=1.5))
        if st == 'shemagh':
            out.append(capsule(fc(-6), fc(-14, 1), 3.5, 2.5, mat, seed + 1)); out.append(ellipse(fc(-1), 8.5, 10, face, mat, seed, dome=0.9))
        if st == 'mask':
            ca, sa = math.cos(face), math.sin(face)
            out.append(capsule(fc(5), fc(11), 5.5, 1.2, mat, seed))
    return out

def leg_parts(spec, Lg, seed):
    kind, mat = spec['kind'], spec['mat']; out = []
    if kind == 'pants':
        for nm in ('legB', 'legA'):
            hp, kn, ft = Lg[nm]
            out.append(union(capsule(hp, kn, 5.2, 4.8, mat, seed), capsule(kn, ft, 4.8, 4.0, mat, seed + 2)))
        c, rx, ry, a = Lg['pelvis']
        out.append(ellipse(c, rx + 1, ry, a, mat, seed))
    if kind == 'boot':
        for nm in ('legB', 'legA'):
            hp, kn, ft = Lg[nm]
            ang = math.atan2(ft[1] - kn[1], ft[0] - kn[0]) if math.hypot(ft[0] - kn[0], ft[1] - kn[1]) > 2 else 0.0
            out.append(capsule(ft, (ft[0] + math.cos(ang) * 4, ft[1] + math.sin(ang) * 4), 3.6, 3.4, mat, seed))
    return out

def prop_parts(P):
    out = []
    for kind, pos, ang in P.get('props', []):
        ca, sa = math.cos(ang), math.sin(ang)
        Q = lambda s, o=0: (pos[0] + ca * s - sa * o, pos[1] + sa * s + ca * o)
        if kind == 'knife': out += [capsule(Q(-4), Q(2), 1.7, 1.7, 'black', square=True), capsule(Q(2), Q(13), 1.5, 0.6, 'steel', square=True)]
        if kind == 'hatchet': out += [capsule(Q(-5), Q(15), 1.6, 1.6, 'wood', square=True), rbox(Q(14, 3.5), 5, 8, ang, 'steel', rr=1.2)]
        if kind == 'radio': out += [rbox(pos, 5, 8, ang, 'radio', rr=1.2), capsule(Q(0, -4), Q(0, -9), 0.8, 0.8, 'black')]
        if kind == 'pick': out += [capsule(Q(0), Q(7), 0.7, 0.5, 'steel', square=True)]
        if kind == 'mag': out += [capsule(Q(0), Q(7), 2.0, 2.0, 'gunmetal', square=True)]
    return out

def nv_parts(P, default):
    st = P.get('nv') or default
    face = P.get('face', 0.0); hc = P['head'][0]
    fc = lambda d, o=0.0: (hc[0] + 0.5 + math.cos(face) * d - math.sin(face) * o, hc[1] + 1.5 + math.sin(face) * d + math.cos(face) * o)
    d = {'up': 3.5, 'mid': 7.5, 'down': 9.5}[st]
    out = [rbox(fc(d), 6, 10 if st != 'up' else 9, face, 'nvg', rr=1.5)]
    if st == 'down': out += [ellipse(fc(d + 3.5, -2.6), 1.8, 1.8, 0, 'lens'), ellipse(fc(d + 3.5, 2.6), 1.8, 1.8, 0, 'lens')]
    return out

# ---------------------------------------------------------------- the layer table

def L(kind, mat=None, sh=0, **kw): return dict(kind=kind, mat=mat, sh=sh, **kw)
LAYERS = {
    'skin0': L('skin', 'skin0', 70), 'skin1': L('skin', 'skin1', 70), 'skin2': L('skin', 'skin2', 70), 'skin3': L('skin', 'skin3', 70),
    'boot0': L('boot', 'boot_brown'), 'boot1': L('boot', 'boot_black'),
    'pants_0': L('pants', 'woodland'), 'pants_2': L('pants', 'multicam'), 'pants_4': L('pants', 'flecktarn'), 'pants_6': L('pants', 'urban'),
    'pants_11': L('pants', 'olive'), 'cbot0': L('pants', 'jeans'), 'cbot4': L('pants', 'c_black2'),
    'shirt_2': L('top', 'multicam', body='khaki'),
    'jacket_0': L('top', 'woodland'), 'jacket_2': L('top', 'multicam'), 'jacket_4': L('top', 'flecktarn'), 'jacket_6': L('top', 'urban'), 'jacket_11': L('top', 'olive'),
    'ctop1': L('top', 'flannel'), 'ctop2': L('top', 'c_gray'), 'ctop3': L('top', 'c_black'), 'ctop4': L('top', 'c_od', sleeves=False), 'ctop9': L('top', 'c_brown'),
    'glove_0': L('glove', 'woodland'), 'glove_2': L('glove', 'multicam'),
    'arm_carrier_2': L('armor', 'multicam', style='carrier'), 'arm_carrier_11': L('armor', 'olive', style='carrier'),
    'arm_heavy_6': L('armor', 'urban', style='heavy'), 'arm_rig_11': L('armor', 'olive', style='rig'), 'arm_scrap': L('armor', 'rust', style='scrap'),
    'ch0': L('chest', style='ch0'), 'ch1': L('chest', style='ch1'), 'ch2': L('chest', style='ch2'), 'ch3': L('chest', style='ch3'),
    'pk_assault_2': L('pack', 'multicam', style='assault'), 'pk_ruck_5': L('pack', 'ruck', style='ruck'), 'pk_sack': L('pack', 'burlap', style='sack'),
    'fg3': L('head', 'shemagh', style='shemagh'), 'fg4': L('head', 'mask', style='mask'),
    'hw_highcut_2': L('head', 'multicam', 80, style='highcut'), 'hw_beanie': L('head', 'beanie', 80, style='beanie'),
    'hw_ballcap_11': L('head', 'olive', 80, style='ballcap'), 'hw_ballcap_13': L('head', 'cap_black', 80, style='ballcap'),
    'hw_boonie_0': L('head', 'woodland', 80, style='boonie'), 'hw_boonie_11': L('head', 'olive', 80, style='boonie'),
    'hw_hood': L('head', 'hood', 80, style='hood'), 'hw_steel': L('head', 'steel_g', 80, style='steel'),
    'mt_headset': L('head', style='headset'),
    'nvu': L('nv', 'up', 60), 'nvd': L('nv', 'down', 60), 'props': L('props'),
}
for g in GUNS: LAYERS[f'wpn_{g}'] = L('wpn', g)

def render(lid, P=None, Lg=None):
    """One 160 px frame of one layer. P = an upper or full-body pose; Lg = a legs-row pose."""
    spec = LAYERS[lid]; kind = spec['kind']
    cv = Canvas(); seed = sum(map(ord, lid))
    if Lg is not None:
        if kind in ('pants', 'boot'):
            for p in leg_parts(spec, Lg, seed): cv.paint(p)
        return cv.image()
    if P.get('legs') and kind in ('pants', 'boot'):
        for p in leg_parts(spec, P['legs'], seed): cv.paint(p)
        return cv.image()
    if kind == 'wpn':
        gid = spec['mat']; g = P['gun']
        if g is None or (g == SLUNG and gid in PISTOLS): return cv.image()
        if g == SLUNG:
            for p in gun_parts(gid, (50, 106), math.radians(-62), 1.0): cv.paint(p)
            (tc, rx, ry, ta) = P['torso']
            body = ellipse(tc, rx + 4, ry + 1, ta, 'black').mask | rbox(_at(tc, ta)(-15, 1), 16, 27, ta, 'black').mask
            cv.a[body] = 0
        else:
            bt, ga, sc = g
            if gid in PISTOLS and g is DOWN: bt = (80, 92)
            for p in gun_parts(gid, bt, ga, sc, P.get('pump', 0), P.get('bolt', 0)): cv.paint(p)
    elif kind == 'nv':
        for p in nv_parts(P, spec['mat']): cv.paint(p)
    elif kind == 'props':
        for p in prop_parts(P): cv.paint(p)
    else:
        for p in upper_parts(spec, P, seed): cv.paint(p)
    if spec['sh']: cv.ground_shadow(spec['sh'])
    return cv.image()

# ---------------------------------------------------------------- sheets

# Rows: 0 upper (15), 1 legs (18), 2 full-body (prone, dead, clamber, down), 3-5 action frames, 6 extra legs.
ROWS = 7
def sheet_cells():
    cells = []
    U, A, Lg, F, X = UPPER_POSES(), ACT_POSES(), LEG_POSES(), FULL_POSES(), LEGX_POSES()
    for i, n in enumerate(UPPER_NAMES): cells.append((i, 0, U[n], None))
    for i, n in enumerate(LEG_NAMES): cells.append((i, 1, None, Lg[n]))
    for i, n in enumerate(FULL_NAMES): cells.append((i, 2, F[n], None))
    for k, n in enumerate(ACT_NAMES): cells.append((k % COLS, 3 + k // COLS, A[n], None))
    for i, n in enumerate(LEGX_NAMES): cells.append((i, 6, None, X[n]))
    return cells

def write_layer(lid, cells=None):
    cells = cells or sheet_cells()
    im = Image.new('RGBA', (COLS * S, ROWS * S))
    for (c, r, P, Lg) in cells:
        im.paste(render(lid, P=P, Lg=Lg), (c * S, r * S))
    im.save(os.path.join(WEAR, lid + '.png'), optimize=True)

def write_meta():
    meta = dict(frame=S, cols=COLS, legs=LEG_NAMES, upper=UPPER_NAMES, full=FULL_NAMES, act=ACT_NAMES, legx=LEGX_NAMES,
                rows=dict(upper=0, legs=1, full=2, act=3, legx=6), layers=list(LAYERS))
    with open(os.path.join(WEAR, 'layers.json'), 'w') as f: json.dump(meta, f)
    # icon crop boxes for the inventory (the idle frame, or the standing legs for trousers and boots)
    box = {}
    for lid in LAYERS:
        im = Image.open(os.path.join(WEAR, lid + '.png'))
        b = im.crop((0, 0, S, S)).getbbox() or im.crop((0, S, S, 2 * S)).getbbox()
        if b: box[lid] = list(b)
    with open(os.path.join(ROOT, 'src', 'data', 'wearbox.ts'), 'w') as f:
        f.write('// Generated by tools/anim.py: where each layer\'s idle frame sits in its 160 px cell (inventory icons).\n')
        f.write('export const WEARBOX: Record<string, [number, number, number, number]> = ' + json.dumps(box) + ';\n')

def compose(P, lids, Lg=None):
    out = Image.new('RGBA', (S, S))
    for l in lids: out.alpha_composite(render(l, P=P, Lg=Lg))
    return out

if __name__ == '__main__':
    args = sys.argv[1:] or ['all']
    if args[0] == 'all':
        cells = sheet_cells()
        ids = args[1:] or list(LAYERS)
        for lid in ids:
            write_layer(lid, cells); print('wrote', lid, flush=True)
        write_meta()
