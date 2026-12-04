"""HUD / Gunsmith gun silhouettes (public/assets/img/hud_<id>.png): flat off-white side views,
176 x 60, muzzle to the right, matching the original six. Drawn at 4x and thresholded so the
edges stay crisp. Usage: python3 tools/hudguns.py [ids...]   (default: every gun listed here)
"""
import os, sys
from PIL import Image, ImageDraw

W, H, K = 176, 60, 4
COL = (236, 236, 236, 255)
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'public', 'assets', 'img')

def draw(shapes):
    im = Image.new('L', (W * K, H * K), 0); d = ImageDraw.Draw(im)
    for s in shapes:
        kind, *a = s
        if kind == 'r':   # rounded rect x0 y0 x1 y1 [radius]
            x0, y0, x1, y1, *r = a
            d.rounded_rectangle([x0 * K, y0 * K, x1 * K, y1 * K], radius=(r[0] if r else 1.2) * K, fill=255)
        elif kind == 'p':  # polygon
            d.polygon([(x * K, y * K) for x, y in a[0]], fill=255)
        elif kind == 'c':  # circle cx cy r
            cx, cy, r = a; d.ellipse([(cx - r) * K, (cy - r) * K, (cx + r) * K, (cy + r) * K], fill=255)
        elif kind == 'x':  # cut a hole (trigger guard gaps, stock windows)
            x0, y0, x1, y1 = a; d.rounded_rectangle([x0 * K, y0 * K, x1 * K, y1 * K], radius=0.8 * K, fill=0)
    im = im.resize((W, H), Image.LANCZOS).point(lambda v: 255 if v > 110 else 0)
    out = Image.new('RGBA', (W, H), (0, 0, 0, 0)); out.paste(Image.new('RGBA', (W, H), COL), mask=im)
    return out

GUNS = {
    # RK-74 light machine gun: long, box of belted ammo under the receiver, carry handle, folded bipod
    'rk74': [('p', [(2, 22), (36, 18), (36, 38), (4, 43)]), ('r', 34, 15, 104, 36, 2), ('r', 44, 10, 88, 16, 2), ('r', 58, 5, 74, 12, 3),
             ('p', [(38, 34), (48, 34), (46, 52), (36, 52)]), ('r', 52, 34, 80, 54, 3), ('x', 48, 37, 51, 42),
             ('r', 102, 18, 134, 34, 2), ('r', 132, 22, 166, 30), ('r', 162, 19, 174, 33, 2), ('r', 146, 13, 151, 24),
             ('r', 110, 32, 150, 37, 1.5)],
    # Kestrel bolt rifle: wooden stock, scope with bells, bolt knob, long barrel
    'k98m': [('p', [(2, 24), (44, 26), (62, 28), (62, 40), (46, 38), (32, 48), (4, 48)]), ('r', 58, 23, 96, 35, 2), ('p', [(92, 24), (172, 26), (172, 31), (92, 34)]),
             ('r', 60, 12, 104, 20, 3), ('r', 54, 7, 66, 23, 3), ('r', 94, 6, 108, 24, 3), ('r', 67, 18, 73, 26), ('r', 88, 18, 94, 26),
             ('r', 68, 33, 72, 42), ('c', 70, 43, 4), ('p', [(50, 36), (62, 36), (64, 44), (52, 44)]), ('x', 54, 37, 59, 41)],
    # SA-12 semi-auto shotgun: pistol-grip stock, tall receiver, magazine tube under the barrel
    'sa12': [('p', [(2, 21), (38, 19), (38, 37), (4, 43)]), ('r', 36, 14, 86, 36, 3), ('p', [(42, 34), (52, 34), (50, 53), (40, 53)]),
             ('x', 53, 38, 59, 43), ('r', 54, 34, 62, 40, 1.5), ('r', 84, 18, 164, 26, 1.5), ('r', 84, 25, 154, 34, 3), ('r', 98, 23, 124, 37, 3),
             ('r', 160, 14, 165, 20), ('r', 44, 9, 52, 16, 1.5)],
    # R6 revolver: curved grip, round cylinder, full-length underlug
    'r6': [('p', [(52, 30), (68, 30), (66, 50), (58, 58), (42, 58), (46, 44)]), ('r', 54, 18, 86, 36, 3), ('c', 78, 28, 11),
           ('r', 86, 17, 130, 28, 2), ('r', 86, 26, 126, 34, 2), ('r', 123, 12, 128, 19), ('p', [(52, 20), (54, 10), (60, 11), (60, 21)]),
           ('r', 64, 34, 76, 46, 3), ('x', 67, 36, 73, 42)],
}

if __name__ == '__main__':
    for gid in sys.argv[1:] or list(GUNS):
        draw(GUNS[gid]).save(os.path.join(OUT, f'hud_{gid}.png'), optimize=True); print('wrote hud_' + gid)
