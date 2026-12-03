"""Top-down animal sprites for IRONLINE at true scale (96 px = 1 m).

Each animal is built from rounded body parts laid along curved spines (body, neck, head, tail, legs, ears, wings),
each with a width and height profile. The parts are combined with a height buffer, lit from a low sun at the upper
left, given fur/feather texture, ambient occlusion and a soft drop shadow, then reduced from 4x supersampling.
Animals face right (+x). Frames: idle, walkA, walkB, run (or flyA/flyB for birds), dead (lying on its side)."""
import math, os
import numpy as np
from PIL import Image, ImageFilter

PPM = 96; SS = 4; K = PPM * SS
OUT = os.environ.get('ANIMALS_OUT', '/home/claude/art/out/animals')
LIGHT = np.array([-0.55, -0.6, 0.58]); LIGHT = LIGHT / np.linalg.norm(LIGHT)


class Canvas:
    def __init__(s, w_m, h_m):
        s.W, s.H = int(w_m * K), int(h_m * K)
        s.z = np.full((s.H, s.W), -1e9, np.float32); s.rgb = np.zeros((s.H, s.W, 3), np.float32); s.tex = np.zeros((s.H, s.W), np.float32)
        yy, xx = np.mgrid[0:s.H, 0:s.W]; s.X = (xx + 0.5) / K; s.Y = (yy + 0.5) / K
        s.rng = np.random.default_rng(7)

    def tube(s, pts, width, height, colour, z0=0.0, fur=1.0):
        """A rounded part along the polyline `pts` (metres). width(t)/height(t): half-width and height at arc fraction t
        (0 = first point). colour(t, v) -> rgb, v in [-1, 1] across the part (left to right of travel)."""
        P = np.array(pts, np.float32); seg = P[1:] - P[:-1]; sl = np.hypot(seg[:, 0], seg[:, 1]); tot = sl.sum(); acc = np.concatenate([[0], np.cumsum(sl)])
        best = np.full(s.X.shape, 1e9, np.float32); T = np.zeros_like(best); S = np.zeros_like(best)
        for i in range(len(seg)):
            dx, dy = seg[i]; L2 = max(1e-9, dx * dx + dy * dy)
            u = np.clip(((s.X - P[i, 0]) * dx + (s.Y - P[i, 1]) * dy) / L2, 0, 1)
            qx, qy = P[i, 0] + u * dx, P[i, 1] + u * dy; d = np.hypot(s.X - qx, s.Y - qy)
            side = np.sign((s.X - P[i, 0]) * dy - (s.Y - P[i, 1]) * dx)
            m = d < best; best = np.where(m, d, best); T = np.where(m, (acc[i] + u * sl[i]) / tot, T); S = np.where(m, side, S)
        w = np.vectorize(width, otypes=[np.float32])(T) if not callable(getattr(width, 'vec', None)) else width.vec(T)
        inside = best < w
        if not inside.any(): return
        v = np.where(inside, best / np.maximum(w, 1e-6), 1) * S
        h = np.vectorize(height, otypes=[np.float32])(T)
        z = z0 + h * np.sqrt(np.clip(1 - v * v, 0, 1))
        upd = inside & (z > s.z)
        col = colour(T, v)
        s.z = np.where(upd, z, s.z); s.rgb = np.where(upd[..., None], col, s.rgb); s.tex = np.where(upd, fur, s.tex)

    def blob(s, cx, cy, rx, ry, rot, height, rgb, z0=0.0, fur=1.0):
        c, sn = math.cos(rot), math.sin(rot); p0 = (cx - c * rx, cy - sn * rx); p1 = (cx + c * rx, cy + sn * rx)
        col = np.array(rgb, np.float32)
        s.tube([p0, p1], lambda t: ry * math.sqrt(max(0.0, 1 - (2 * t - 1) ** 2)) + 1e-4, lambda t: height, lambda T, v: np.broadcast_to(col, T.shape + (3,)), z0, fur)

    def render(s, fur_len=5, fur_amt=0.22):
        a = (s.z > -1e8).astype(np.float32)
        z = np.where(a > 0, s.z, 0).astype(np.float32)
        zi = Image.fromarray((z * 255 / max(1e-6, z.max())).astype(np.uint8)).filter(ImageFilter.GaussianBlur(SS * 1.6))
        zs = np.asarray(zi, np.float32) / 255 * max(1e-6, z.max())
        gy, gx = np.gradient(zs * K)
        n = np.dstack([-gx, -gy, np.ones_like(gx) * 1.0]); n /= np.linalg.norm(n, axis=2, keepdims=True)
        lam = np.clip((n * LIGHT).sum(2), 0, 1); shade = 0.42 + 0.78 * lam
        # fur: streaky noise stretched along x (the animals face right), stronger where `tex` says so
        rnd = s.rng.random((s.H // 2 + 1, s.W // (2 * fur_len) + 1)).astype(np.float32)
        noise = np.asarray(Image.fromarray((rnd * 255).astype(np.uint8)).resize((s.W, s.H), Image.BILINEAR), np.float32) / 255 - 0.5
        fine = s.rng.random((s.H, s.W)).astype(np.float32) - 0.5
        texm = 1 + (noise * 0.9 + fine * 0.5) * fur_amt * s.tex
        # ambient occlusion: darker where a part tucks under another
        zb = np.asarray(Image.fromarray((z * 255 / max(1e-6, z.max())).astype(np.uint8)).filter(ImageFilter.GaussianBlur(SS * 4)), np.float32) / 255 * max(1e-6, z.max())
        ao = np.clip(1 - np.maximum(0, zb - z) * 6, 0.55, 1)
        col = np.clip(s.rgb * shade[..., None] * texm[..., None] * ao[..., None], 0, 255)
        img = np.dstack([col, a * 255]).astype(np.uint8); im = Image.fromarray(img, 'RGBA')
        # soft edge + drop shadow toward the lower right
        alpha = im.split()[3].filter(ImageFilter.GaussianBlur(SS * 0.5)); im.putalpha(alpha)
        sh = alpha.filter(ImageFilter.GaussianBlur(SS * 3)).point(lambda q: int(q * 0.45))
        out = Image.new('RGBA', im.size, (0, 0, 0, 0)); shadow = Image.new('RGBA', im.size, (0, 0, 0, 255)); shadow.putalpha(sh)
        out.alpha_composite(shadow, (int(SS * 4), int(SS * 5))); out.alpha_composite(im)
        return out.resize((s.W // SS, s.H // SS), Image.LANCZOS)


def prof(*pairs):
    """A smooth profile through (t, value) control points (eased, no kinks, so bodies have no creases)."""
    ts = np.array([p[0] for p in pairs], float); vs = np.array([p[1] for p in pairs], float)
    g = np.linspace(0, 1, 401); lin = np.interp(g, ts, vs)
    k = np.exp(-0.5 * (np.arange(-30, 31) / 10) ** 2); k /= k.sum()
    sm = np.convolve(np.pad(lin, 30, mode='edge'), k, mode='valid')
    def f(t): return float(np.interp(t, g, sm))
    return f


def coat(base, spine=None, flank=None, patch=None):
    """Colour across a part: a darker spine line, lighter flanks, optional patch(T, v) -> (mask, rgb)."""
    b = np.array(base, np.float32); sp = np.array(spine or [c * 0.72 for c in base], np.float32); fl = np.array(flank or [min(255, c * 1.12) for c in base], np.float32)
    def f(T, v):
        k = np.clip(np.abs(v), 0, 1)[..., None]
        col = sp * (1 - np.clip(k * 2.2, 0, 1)) + b * np.clip(k * 2.2, 0, 1)
        col = col * (1 - np.clip((k - 0.5) * 2, 0, 1)) + fl * np.clip((k - 0.5) * 2, 0, 1)
        if patch: m, rgb = patch(T, v); col = np.where(m[..., None], np.array(rgb, np.float32), col)
        return col
    return f


def solid(rgb):
    c = np.array(rgb, np.float32)
    return lambda T, v: np.broadcast_to(c, T.shape + (3,))


def leg(cv, x, y, ang, length, w, rgb, z0=0.02):
    cv.tube([(x, y), (x + math.cos(ang) * length, y + math.sin(ang) * length)], prof((0, w), (1, w * 0.6)), prof((0, w * 0.8), (1, w * 0.5)), solid(rgb), z0, 0.3)


def swing(frame):
    return {'idle': 0.0, 'walkA': 1.0, 'walkB': -1.0, 'run': 1.6}.get(frame, 0.0)


# ------------------------------------------------------------------------------------------------ deer
def deer(frame, buck=False):
    """Black-tailed deer, ~1.7 m nose to tail, 0.45 m across the hips."""
    cv = Canvas(2.1, 1.4 if frame == 'dead' else 1.1); cy = 0.5 if frame == 'dead' else 0.55; x0 = 0.15
    base, spine = (124, 90, 60), (82, 60, 42); hoof = (46, 38, 32)
    if frame == 'dead':
        # lying on its side: the whole flank faces up, legs stretched out one way
        for (lx, a) in ((0.55, 1.25), (0.7, 1.4), (1.25, 1.2), (1.38, 1.05)): leg(cv, x0 + lx, cy + 0.12, a, 0.5, 0.04, (108, 80, 54))
        cv.tube([(x0 + 0.1, cy), (x0 + 0.6, cy - 0.02), (x0 + 1.25, cy - 0.01)], prof((0, .1), (.15, .24), (.6, .22), (.9, .2), (1, .12)), prof((0, .1), (.5, .2), (1, .14)), coat((134, 98, 66), (96, 70, 48), (190, 162, 128)), 0, 1)
        cv.tube([(x0 + 1.2, cy), (x0 + 1.45, cy - 0.18), (x0 + 1.6, cy - 0.3)], prof((0, .1), (.6, .055), (1, .05)), prof((0, .12), (1, .07)), coat(base, spine), 0.02)
        cv.tube([(x0 + 1.58, cy - 0.3), (x0 + 1.85, cy - 0.34)], prof((0, .07), (.6, .055), (1, .025)), prof((0, .08), (1, .04)), coat((116, 86, 58), (80, 60, 42)), 0.05)
        cv.blob(x0 + 1.6, cy - 0.4, 0.07, 0.03, -0.5, 0.05, (150, 112, 80), 0.1)
        return cv.render()
    sw = swing(frame); run = frame == 'run'; st = 1.08 if run else 1.0
    # legs first (under the body): front pair under the shoulders, hind pair under the hips
    for (lx, side, ph) in ((0.42, 1, 0), (0.42, -1, math.pi), (1.12, 1, math.pi), (1.12, -1, 0)):
        if frame == 'idle': continue
        reach = 0.22 * sw * math.cos(ph) * (1.3 if run else 1)
        leg(cv, x0 + lx * st, cy + side * 0.09, math.atan2(side * 0.07, reach) if abs(reach) > 1e-3 else side * math.pi / 2, math.hypot(reach, 0.07) + 0.03, 0.036, hoof)
    # body: narrow waist between shoulders and hips; the rump patch is pale
    rump = lambda T, v: ((T < 0.1) & (np.abs(v) > 0.35), (198, 182, 156))
    cv.tube([(x0, cy), (x0 + 0.7 * st, cy), (x0 + 1.25 * st, cy)], prof((0, .07), (.08, .17), (.25, .2), (.5, .15), (.78, .19), (.92, .16), (1, .09)),
            prof((0, .12), (.25, .22), (.5, .2), (.8, .24), (1, .16)), coat(base, spine, (146, 108, 72), rump), 0, 1)
    cv.blob(x0 - 0.02, cy, 0.07, 0.04, 0, 0.2, (36, 30, 26), 0.06)                          # black tail on top of the pale rump
    # neck and head: carried up and forward; lowered a little when grazing (idle)
    graze = frame == 'graze'
    hy = cy + (0.05 if frame == 'idle' else 0.03 if graze else 0)
    nx = x0 + 1.22 * st
    # grazing: the neck reaches forward and down, so from above it looks longer and the head sits low, nose in the grass
    reach, nh, hh = (0.5, prof((0, .24), (.5, .16), (1, .07)), prof((0, .08), (.5, .06), (1, .04))) if graze else (0.35, prof((0, .24), (1, .3)), prof((0, .32), (.5, .3), (1, .26)))
    cv.tube([(nx, cy), (nx + reach * 0.57, (cy + hy) / 2), (nx + reach, hy)], prof((0, .1), (1, .06)), nh, coat(base, spine), 0.02)
    hx = nx + reach + 0.01
    cv.tube([(hx - 0.05, hy), (hx + 0.12, hy), (hx + 0.24, hy)], prof((0, .065), (.4, .07), (.85, .04), (1, .02)), hh,
            coat((118, 88, 60), (90, 68, 48), None, lambda T, v: (T > 0.88, (36, 30, 28))), 0.02)
    for s in (-1, 1):                                                                         # ears: big, angled out
        cv.blob(hx - 0.03, hy + s * 0.09, 0.075, 0.035, s * 0.75, 0.1 if graze else 0.36, (150, 114, 82), 0.0)
    if buck:
        g = 0.3 if graze else 0.0
        for s in (-1, 1):
            cv.tube([(hx, hy + s * 0.03), (hx - 0.05, hy + s * 0.14), (hx + 0.05, hy + s * 0.22)], prof((0, .012), (1, .008)), prof((0, .42 - g), (1, .44 - g)), solid((196, 178, 150)), 0.0, 0)
            cv.tube([(hx - 0.04, hy + s * 0.12), (hx + 0.08, hy + s * 0.12)], prof((0, .01), (1, .007)), prof((0, .43 - g), (1, .45 - g)), solid((196, 178, 150)), 0.0, 0)
    return cv.render()


# ------------------------------------------------------------------------------------------------ rabbit
def rabbit(frame):
    cv = Canvas(0.62, 0.42); cy = 0.21; x0 = 0.12; base = (122, 106, 86)
    if frame == 'dead':
        cv.tube([(x0, cy), (x0 + 0.25, cy + 0.02)], prof((0, .06), (.5, .09), (1, .06)), prof((0, .08), (1, .07)), coat((132, 116, 94), (96, 84, 68), (170, 156, 134)), 0, 1)
        cv.blob(x0 + 0.3, cy + 0.05, 0.05, 0.04, 0.3, 0.07, (128, 112, 92), 0.01)
        for a in (1.2, 1.5): leg(cv, x0 + 0.06, cy + 0.05, a, 0.1, 0.02, (110, 96, 78))
        return cv.render(fur_len=2)
    hop = {'idle': 1.0, 'walkA': 1.15, 'walkB': 0.92, 'run': 1.3}[frame]
    if frame in ('walkA', 'run'):
        for s in (-1, 1): cv.blob(x0 - 0.02, cy + s * 0.06, 0.07, 0.022, 0, 0.04, (104, 90, 72))   # hind feet kicked back
    cv.tube([(x0, cy), (x0 + 0.24 * hop, cy)], prof((0, .07), (.3, .1), (.7, .085), (1, .06)), prof((0, .1), (.4, .14), (1, .11)), coat(base, (92, 80, 64), (146, 130, 108)), 0, 1)
    cv.blob(x0 - 0.01, cy, 0.03, 0.03, 0, 0.13, (230, 226, 218), 0.0, 0.2)                   # cotton tail
    hx = x0 + 0.27 * hop
    cv.tube([(hx - 0.04, cy), (hx + 0.07, cy)], prof((0, .05), (.6, .045), (1, .02)), prof((0, .15), (1, .12)), coat((128, 112, 92), (98, 86, 70)), 0.0)
    for s in (-1, 1): cv.tube([(hx - 0.01, cy + s * 0.02), (hx - 0.12, cy + s * 0.035)], prof((0, .018), (.5, .022), (1, .01)), prof((0, .2), (1, .17)), solid((138, 118, 96)), 0, 0.4)
    return cv.render(fur_len=2, fur_amt=0.18)


# ------------------------------------------------------------------------------------------------ birds
def bird(kind, frame):
    goose = kind == 'goose'
    L, span = (0.9, 1.6) if goose else (0.46, 0.98)
    cv = Canvas(L * 1.5, span * 1.12); cx = L * 0.6; cy = span * 0.56
    if goose: body, back, wingc, tip, headc = (124, 112, 94), (98, 88, 74), (106, 96, 80), (52, 48, 44), (22, 20, 20)
    else: body, back, wingc, tip, headc = (30, 30, 36), (22, 22, 28), (26, 26, 32), (16, 16, 20), (20, 20, 24)
    fly = frame in ('flyA', 'flyB'); up = frame == 'flyA'
    if fly:
        sp = span * (0.5 if up else 0.38); back = 0.0 if up else 0.1 * L
        for sd in (-1, 1):
            root = (cx + 0.06 * L, cy + sd * 0.06 * L); tipp = (cx - back - 0.02 * L, cy + sd * sp)
            chord = prof((0, .2 * L), (.45, .19 * L), (.8, .13 * L), (1, .06 * L))
            # the wing surface: leading edge from body to tip, trailing edge set back by the chord
            mid = ((root[0] + tipp[0]) / 2, (root[1] + tipp[1]) / 2)
            cv.tube([(root[0] - 0.08 * L, root[1]), (mid[0] - 0.08 * L, mid[1]), (tipp[0] - 0.04 * L, tipp[1])], lambda t: chord(t) * 0.55, prof((0, .07 * L), (1, .04 * L)),
                    lambda T, v: np.array(wingc, np.float32) * (1 - np.clip(T[..., None] - 0.55, 0, 1) * 1.2) + np.array(tip, np.float32) * np.clip(T[..., None] - 0.55, 0, 1) * 1.2, 0.03, 0.8)
            for k in range(5):   # separated primaries at the tip ("fingers")
                t = 0.72 + k * 0.06; fx = root[0] + (tipp[0] - root[0]) * t - 0.1 * L; fy = root[1] + (tipp[1] - root[1]) * t
                cv.tube([(fx, fy), (fx - 0.16 * L - k * 0.01 * L, fy + sd * 0.03 * L * (k + 1))], prof((0, .025 * L), (1, .012 * L)), prof((0, .04 * L), (1, .03 * L)), solid(tip), 0.035, 0.5)
    if frame == 'dead':
        cv.tube([(cx - 0.3 * L, cy), (cx + 0.2 * L, cy + 0.04 * L)], prof((0, .08 * L), (.5, .16 * L), (1, .1 * L)), prof((0, .06), (1, .07)), coat(body, back), 0, 1)
        for k in range(6):   # one wing spread out on the ground
            t = k / 5; cv.tube([(cx - 0.05 * L + 0.04 * L * t, cy + 0.08 * L + t * 0.32 * L), (cx - 0.4 * L, cy + 0.12 * L + t * 0.36 * L)], prof((0, .04 * L), (1, .018 * L)), prof((0, .03), (1, .02)), solid(tuple(int(a * (1 - t) + b * t) for a, b in zip(wingc, tip))), 0.01, 0.6)
        if goose: cv.tube([(cx + 0.18 * L, cy + 0.03 * L), (cx + 0.38 * L, cy - 0.12 * L), (cx + 0.5 * L, cy - 0.1 * L)], prof((0, .045 * L), (1, .04 * L)), prof((0, .05), (1, .05)), solid(headc), 0.02)
        else: cv.blob(cx + 0.27 * L, cy + 0.01 * L, 0.08 * L, 0.06 * L, 0.2, 0.06, headc, 0.02)
        return cv.render(fur_len=3, fur_amt=0.14)
    # tail
    if goose: cv.tube([(cx - 0.38 * L, cy), (cx - 0.5 * L, cy)], prof((0, .06 * L), (1, .045 * L)), prof((0, .08), (1, .06)), solid((30, 28, 26)), 0.04)
    else:
        for s in (-0.6, -0.2, 0.2, 0.6): cv.tube([(cx - 0.3 * L, cy), (cx - 0.52 * L, cy + s * 0.07 * L)], prof((0, .04 * L), (1, .03 * L)), prof((0, .05), (1, .04)), solid(tip), 0.03, 0.5)
    # body with folded wings lying along the back
    cv.tube([(cx - 0.36 * L, cy), (cx + 0.22 * L, cy)], prof((0, .08 * L), (.35, .17 * L), (.75, .16 * L), (1, .1 * L)), prof((0, .1 * L), (.5, .22 * L), (1, .18 * L)),
            coat(body, back, None), 0, 1)
    if not fly:
        for s in (-1, 1):
            cv.tube([(cx + 0.14 * L, cy + s * 0.09 * L), (cx - 0.38 * L, cy + s * 0.07 * L)], prof((0, .07 * L), (.7, .065 * L), (1, .03 * L)), prof((0, .2 * L), (1, .16 * L)),
                    coat(wingc, back, tip, (lambda T, v: (T > 0.62, tip))), 0.012, 0.7)
    # neck and head
    if goose:
        nx = cx + 0.2 * L; ex = nx + (0.3 if frame != 'idle' else 0.24) * L; ey = cy + (0.0 if frame != 'idle' else 0.05 * L)
        cv.tube([(nx, cy), (ex, ey)], prof((0, .055 * L), (1, .04 * L)), prof((0, .22 * L), (1, .28 * L)), solid(headc), 0.02, 0.3)
        cv.tube([(ex - 0.03 * L, ey), (ex + 0.12 * L, ey)], prof((0, .05 * L), (.6, .045 * L), (1, .018 * L)), prof((0, .3 * L), (1, .26 * L)),
                lambda T, v: np.where(((np.abs(v) > 0.55) & (T < 0.55))[..., None], np.array((226, 222, 212), np.float32), np.array(headc, np.float32)), 0.02, 0.2)
    else:
        hx = cx + 0.3 * L
        cv.tube([(hx - 0.08 * L, cy), (hx + 0.06 * L, cy)], prof((0, .1 * L), (.6, .09 * L), (1, .05 * L)), prof((0, .22 * L), (1, .24 * L)), solid(headc), 0.02, 0.4)
        cv.tube([(hx + 0.05 * L, cy), (hx + 0.2 * L, cy)], prof((0, .035 * L), (1, .004)), prof((0, .2 * L), (1, .18 * L)), solid((12, 12, 14)), 0.02, 0)   # heavy beak
    if frame in ('walkA', 'walkB'):
        o = 0.05 * L if frame == 'walkA' else -0.05 * L; foot = (200, 152, 70) if not goose else (28, 26, 24)
        for s in (-1, 1): leg(cv, cx + o * s, cy + s * 0.1 * L, s * 1.2, 0.08 * L, 0.012, foot, -0.01)
    return cv.render(fur_len=3, fur_amt=0.14 if goose else 0.1)


# ------------------------------------------------------------------------------------------------ dogs
DOG_COATS = {'tan': ((170, 128, 82), (128, 92, 58), (196, 162, 118)), 'black': ((40, 38, 36), (26, 24, 22), (58, 56, 52)), 'brindle': ((112, 86, 58), (70, 54, 38), (136, 108, 76))}


def dog(c, frame):
    """A stray of shepherd/lab build, ~0.95 m nose to rump plus tail."""
    base, spine, flank = DOG_COATS[c]; paw = tuple(int(v * 0.8) for v in spine)
    cv = Canvas(1.35, 0.7); cy = 0.35; x0 = 0.28
    if frame == 'sit':
        for s in (-1, 1): cv.blob(x0 + 0.08, cy + s * 0.12, 0.12, 0.07, s * 0.2, 0.2, base, 0.0)        # haunches folded beside it
        cv.tube([(x0 + 0.02, cy), (x0 + 0.4, cy)], prof((0, .13), (.5, .12), (1, .12)), prof((0, .26), (1, .36)), coat(base, spine, flank), 0, 1)
        for s in (-1, 1): leg(cv, x0 + 0.38, cy + s * 0.07, 0, 0.1, 0.028, paw)
        tail = [(x0 + 0.02, cy), (x0 - 0.1, cy + 0.12), (x0 + 0.05, cy + 0.2)]; hx = x0 + 0.48
    else:
        sw = swing(frame); run = frame == 'run'; st = 1.08 if run else 1.0
        for (lx, side, ph) in ((0.06, 1, 0), (0.06, -1, math.pi), (0.5, 1, math.pi), (0.5, -1, 0)):
            if frame == 'idle': leg(cv, x0 + lx * st, cy + side * 0.08, side * math.pi / 2, 0.05, 0.028, paw); continue
            reach = 0.11 * sw * math.cos(ph) * (1.3 if run else 1)
            leg(cv, x0 + lx * st, cy + side * 0.09, math.atan2(side * 0.04, reach), math.hypot(reach, 0.04) + 0.03, 0.034, paw)
        cv.tube([(x0 - 0.03, cy), (x0 + 0.3 * st, cy), (x0 + 0.55 * st, cy)], prof((0, .1), (.15, .14), (.45, .125), (.8, .155), (1, .12)), prof((0, .22), (.5, .28), (1, .32)), coat(base, spine, flank), 0, 1)
        wag = {'idle': 0.12, 'walkA': 0.06, 'walkB': -0.06, 'run': 0.0}[frame]
        tail = [(x0 - 0.04, cy), (x0 - 0.2, cy + wag), (x0 - 0.32, cy + wag * 1.6)]; hx = x0 + 0.62 * st
    cv.tube(tail, prof((0, .035), (.6, .03), (1, .012)), prof((0, .24), (1, .2)), coat(base, spine), 0.0, 1.2)
    cv.tube([(hx - 0.1, cy), (hx + 0.05, cy)], prof((0, .11), (1, .09)), prof((0, .34), (1, .36)), coat(base, spine, flank), 0.0)          # neck/ruff
    head_col = coat(base, spine, flank, (lambda T, v: (T > 0.92, (20, 18, 18))))
    cv.tube([(hx, cy), (hx + 0.11, cy), (hx + 0.23, cy)], prof((0, .085), (.35, .085), (.65, .05), (1, .028)), prof((0, .38), (.5, .37), (1, .32)), head_col, 0.0)
    for s in (-1, 1):
        if c == 'tan': cv.tube([(hx + 0.03, cy + s * 0.05), (hx - 0.02, cy + s * 0.11)], prof((0, .03), (1, .012)), prof((0, .44), (1, .46)), solid(spine), 0, 0.3)      # pricked ears
        else: cv.blob(hx + 0.04, cy + s * 0.075, 0.05, 0.028, s * 1.1, 0.4, spine, 0.0)                                                                                   # floppy ears
    if c == 'black': cv.blob(hx - 0.06, cy, 0.05, 0.045, 0, 0.36, (206, 200, 190), 0.0, 0.3)
    return cv.render(fur_len=4, fur_amt=0.2)


def build():
    os.makedirs(OUT, exist_ok=True); sheet = {}
    for f in ('idle', 'graze', 'walkA', 'walkB', 'run', 'dead'): sheet[f'deer_{f}'] = deer(f)
    for f in ('idle', 'graze', 'walkA', 'walkB', 'run', 'dead'): sheet[f'buck_{f}'] = deer(f, buck=True)
    for f in ('idle', 'walkA', 'walkB', 'run', 'dead'): sheet[f'rabbit_{f}'] = rabbit(f)
    for k in ('crow', 'goose'):
        for f in ('idle', 'walkA', 'walkB', 'flyA', 'flyB', 'dead'): sheet[f'{k}_{f}'] = bird(k, f)
    for c in DOG_COATS:
        for f in ('idle', 'walkA', 'walkB', 'run', 'sit'): sheet[f'dog_{c}_{f}'] = dog(c, f)
    for k, im in sheet.items(): im.save(f'{OUT}/{k}.png', optimize=True)
    return sheet


if __name__ == '__main__':
    s = build()
    rows = {}
    for k, im in s.items(): rows.setdefault(k.rsplit('_', 1)[0], []).append(im)
    W = 1900; H = sum(max(i.height for i in r) * 2 + 16 for r in rows.values()) + 16; y = 8
    c = Image.new('RGBA', (W, H), (74, 84, 56, 255))
    for r in rows.values():
        x = 10; h = max(i.height for i in r) * 2
        for im in r: c.alpha_composite(im.resize((im.width * 2, im.height * 2), Image.LANCZOS), (x, y)); x += im.width * 2 + 16
        y += h + 16
    c.save('/tmp/animals_sheet.png'); print('ok', len(s))
