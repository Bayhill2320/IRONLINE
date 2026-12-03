"""IRONLINE procedural pixel-art engine.

Parts are drawn as hard-edged masks, then shaded as volumes (distance-field
domes lit from the top-left), quantized onto hue-shifted color ramps with
ordered dithering, and given selective outlines plus a dark silhouette line.
"""
import colorsys
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, gaussian_filter

OUTLINE = (12, 14, 13, 255)
BAYER = (np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]) / 16.0) - 0.47


def hx(c):
    c = c.lstrip('#')
    return tuple(int(c[i:i + 2], 16) for i in (0, 2, 4))


def _lerp_hue(h, target, t):
    d = ((target - h + 0.5) % 1.0) - 0.5
    return (h + d * t) % 1.0


def ramp(base, n=7):
    """7-step ramp, index 3 = base color. Shadows drift blue, highlights warm."""
    r, g, b = [v / 255 for v in hx(base)]
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    lm = [0.30, 0.50, 0.72, 1.0, 1.20, 1.40, 1.62]
    hs = [0.10, 0.07, 0.035, 0, 0.02, 0.035, 0.05]
    out = []
    for i in range(n):
        hh = _lerp_hue(h, 0.63, hs[i]) if i < 3 else _lerp_hue(h, 0.13, hs[i])
        ll = min(0.95, l * lm[i] + (0.02 * (i - 3) if i > 3 else 0))
        ss = min(1.0, s * (1.08 if i in (2, 3, 4) else 0.92))
        rr, gg, bb = colorsys.hls_to_rgb(hh, ll, ss)
        out.append((int(rr * 255), int(gg * 255), int(bb * 255), 255))
    return out


def value_noise(w, h, cell, seed):
    rng = np.random.default_rng(seed)
    gw, gh = max(2, w // cell + 2), max(2, h // cell + 2)
    g = Image.fromarray((rng.random((gh, gw)) * 255).astype(np.uint8))
    g = g.resize((gw * cell, gh * cell), Image.BICUBIC)
    a = np.asarray(g, dtype=float)[:h, :w] / 255.0
    return a


def camo_selector(w, h, seed, cell=9, levels=(0.38, 0.55, 0.70)):
    n = gaussian_filter(value_noise(w, h, cell, seed), 1.0)
    n = (n - n.min()) / (n.max() - n.min() + 1e-9)
    sel = np.zeros((h, w), dtype=int)
    for i, t in enumerate(levels):
        sel[n > t] = i + 1
    return sel


def digital_selector(w, h, seed, px=2, levels=(0.42, 0.58, 0.72)):
    n = value_noise(w, h, 7, seed)
    n = n[::px, ::px]
    rng = np.random.default_rng(seed + 1)
    n = n + rng.normal(0, 0.06, n.shape)
    n = np.kron(n, np.ones((px, px)))[:h, :w]
    sel = np.zeros((h, w), dtype=int)
    for i, t in enumerate(levels):
        sel[n > t] = i + 1
    return sel


def grain(w, h, seed, amt=0.35):
    rng = np.random.default_rng(seed)
    return rng.normal(0, amt, (h, w))


def stripes(w, h, period=3, axis=0, amt=-1.0, phase=0):
    a = np.zeros((h, w))
    if axis == 0:
        a[(np.arange(h) + phase) % period == 0, :] = amt
    else:
        a[:, (np.arange(w) + phase) % period == 0] = amt
    return a


class Sprite:
    def __init__(self, w, h, light=(-0.55, -0.65, 0.52)):
        self.w, self.h = w, h
        self.parts = []
        L = np.array(light, dtype=float)
        self.L = L / np.linalg.norm(L)

    # -- shape helpers -------------------------------------------------
    def mask(self, shapes):
        im = Image.new('L', (self.w, self.h), 0)
        d = ImageDraw.Draw(im)
        for s in shapes:
            kind = s[0]
            if kind == 'rect':
                d.rectangle(s[1], fill=255)
            elif kind == 'ell':
                d.ellipse(s[1], fill=255)
            elif kind == 'poly':
                d.polygon(s[1], fill=255)
            elif kind == 'rrect':
                d.rounded_rectangle(s[1], radius=s[2], fill=255)
            elif kind == 'line':
                d.line(s[1], fill=255, width=s[2])
            elif kind == 'circ':
                (cx, cy), r = s[1], s[2]
                d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=255)
            elif kind == 'cut':  # subtract
                sub = self.mask(s[1])
                a = np.asarray(im) > 0
                a = a & ~sub
                im = Image.fromarray((a * 255).astype(np.uint8))
                d = ImageDraw.Draw(im)
        return np.asarray(im) > 0

    def add(self, shapes, mats, R=6, sel=None, tex=None, edge=True, glow=False, grit=None, shift=0.0):
        """mats: a ramp or list of ramps; sel: per-pixel index into mats.
        grit: dict(scuff=prob, dirt=0..1, rust=prob, bare=ramp, seed=int)"""
        if isinstance(mats[0], tuple):
            mats = [mats]
        self.parts.append(dict(m=self.mask(shapes), mats=list(mats), R=R, sel=sel,
                               tex=tex, edge=edge, glow=glow, grit=grit, shift=shift))

    # -- rendering ------------------------------------------------------
    def render(self, outline=True):
        H, W = self.h, self.w
        out = np.zeros((H, W, 4), dtype=np.uint8)
        label = np.full((H, W), -1)
        yy, xx = np.mgrid[0:H, 0:W]
        dith = BAYER[yy % 4, xx % 4]
        for pi, p in enumerate(self.parts):
            m = p['m']
            if not m.any():
                continue
            R = max(1, p['R'])
            d = distance_transform_edt(m)
            hgt = np.sqrt(np.clip(d, 0, R) / R)
            hgt = gaussian_filter(hgt, 0.6) * m
            gy, gx = np.gradient(hgt)
            n = np.dstack([-gx * R * 0.8, -gy * R * 0.8, np.ones_like(hgt)])
            n /= np.linalg.norm(n, axis=2, keepdims=True)
            lam = np.clip((n * self.L).sum(2), 0, 1)
            idx = 3 + (lam - self.L[2]) * 4.2 + p['shift']
            if p['tex'] is not None:
                idx = idx + p['tex']
            sel = p['sel'] if p['sel'] is not None else np.zeros((H, W), dtype=int)
            sel = np.clip(sel, 0, len(p['mats']) - 1)
            mats = list(p['mats'])
            g = p['grit']
            if g:
                rng = np.random.default_rng(g.get('seed', 0) + pi * 31)
                edge_zone = m & (d <= 2.0)
                if g.get('scuff'):
                    sc = edge_zone & (rng.random((H, W)) < g['scuff'])
                    if g.get('bare') is not None:
                        mats.append(g['bare']); sel = np.where(sc, len(mats) - 1, sel)
                        idx = np.where(sc, idx + 0.8, idx)
                    else:
                        idx = np.where(sc, idx + 1.7, idx)
                if g.get('dirt'):
                    dn = value_noise(W, H, 5, g.get('seed', 0) + pi * 7)
                    dn = dn * 0.7 + rng.random((H, W)) * 0.3
                    dm = m & (dn > 1.0 - g['dirt'])
                    mats.append(DIRT); sel = np.where(dm, len(mats) - 1, sel)
                if g.get('rust'):
                    rn = value_noise(W, H, 3, g.get('seed', 0) + pi * 13)
                    rm = m & (rn > 1.0 - g['rust']) & (rng.random((H, W)) < 0.7)
                    mats.append(RUST); sel = np.where(rm, len(mats) - 1, sel)
            idx = idx + dith * 0.9
            if p['edge']:
                # selective outline on the shadow side
                right = np.zeros_like(m); right[:, :-1] = ~m[:, 1:]
                down = np.zeros_like(m); down[:-1, :] = ~m[1:, :]
                left = np.zeros_like(m); left[:, 1:] = ~m[:, :-1]
                up = np.zeros_like(m); up[1:, :] = ~m[:-1, :]
                shadow_edge = m & (right | down)
                light_edge = m & (left | up) & ~shadow_edge
                idx = np.where(shadow_edge, np.minimum(idx, 1.2), idx)
                idx = np.where(light_edge, idx + 0.6, idx)
            idx = np.clip(np.round(idx), 0 if not p['glow'] else 2, 6).astype(int)
            pal = np.array([[c for c in r] for r in mats], dtype=np.uint8)  # (nm,7,4)
            col = pal[sel, idx]
            out[m] = col[m]
            label[m] = pi
        if outline:
            solid = out[..., 3] > 0
            grow = np.zeros_like(solid)
            grow[1:, :] |= solid[:-1, :]; grow[:-1, :] |= solid[1:, :]
            grow[:, 1:] |= solid[:, :-1]; grow[:, :-1] |= solid[:, 1:]
            ol = grow & ~solid
            out[ol] = OUTLINE
        return Image.fromarray(out, 'RGBA')


DIRT = ramp('#4e3f2c')
RUST = ramp('#7a4424')


def compose(pieces, size, shadow=(2, 2, 70)):
    """Stack separately-outlined pieces; each casts a small down-right shadow."""
    out = Image.new('RGBA', size, (0, 0, 0, 0))
    for pc in pieces:
        if pc is None:
            continue
        if shadow:
            a = np.asarray(pc)[..., 3] > 0
            sa = np.zeros(a.shape, np.uint8)
            dx, dy, al = shadow
            sa[dy:, dx:] = a[:-dy, :-dx] * al
            sh = Image.new('RGBA', size, (8, 10, 8, 0)); sh.putalpha(Image.fromarray(sa))
            out.alpha_composite(sh)
        out.alpha_composite(pc)
    return out


def scale(img, k):
    return img.resize((img.width * k, img.height * k), Image.NEAREST)
