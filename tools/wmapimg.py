"""The in-raid map: a 1 px = 1 m paper-ish drawing of the valley made from the ground map, for the Map screen."""
import json, numpy as np
from PIL import Image, ImageDraw, ImageFilter
O = '/home/claude/ironline/public/assets/willamette'
W = json.load(open(f'{O}/world.json')); sp = np.asarray(Image.open(f'{O}/splat.png'))
cols = np.array([np.asarray(Image.open(f'{O}/tiles/{m}.webp').convert('RGB')).reshape(-1, 3).mean(0) for m in W['mats']])
img = cols[sp & 0x7f]
img = np.asarray(Image.fromarray(img.astype(np.uint8)).resize((W['w'], W['h']), Image.BOX)).astype(float)
g = img.mean(2, keepdims=True); img = img * 0.55 + g * 0.45                 # muted, like a field map
img = img * 0.78 + np.array([30, 30, 26]) * 0.22
im = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).convert('RGBA'); d = ImageDraw.Draw(im, 'RGBA')
for b in W['buildings']:
    x0, y0, x1, y1 = b['bounds']; d.rectangle([x0, y0, x1, y1], fill=(40, 38, 34, 255), outline=(20, 20, 18, 255))
for t in W['trees']:
    if t['k'] in ('vine', 'hazel'): continue
    d.ellipse([t['x'] - t['r'] * .8, t['y'] - t['r'] * .8, t['x'] + t['r'] * .8, t['y'] + t['r'] * .8], fill=(44, 60, 40, 150))
im.save(f'{O}/map.webp', quality=88); print(im.size)
