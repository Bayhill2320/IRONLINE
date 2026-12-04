// Screen effects on top of the raid, all driven by Settings → Video: bloom on bright things (lights, flashes,
// sunlit gravel), a muted autumn colour grade, a soft vignette, drifting ground fog and film grain.
import Phaser from 'phaser';
import { settings } from '../settings';

const PPM = 96;
type Ctl = { active: boolean };
export class Post {
  private bloom: (Ctl & { blend: { amount: number } }) | null = null; private grade: Ctl | null = null; private vig: (Ctl & { strength: number; radius: number }) | null = null;
  private fog: Phaser.GameObjects.TileSprite; private fog2: Phaser.GameObjects.TileSprite; private grain: HTMLCanvasElement; private gctx: CanvasRenderingContext2D; private gT = 0; private t = 0;
  private fps: HTMLDivElement; private nvm: Ctl & { colorMatrix: any } | null = null; private tube: HTMLDivElement;
  vision: 'off' | 'green' | 'white' | 'thermal' = 'off'; private pain: (Ctl & { x: number; y: number; strength: number }) | null = null; private painCm: (Ctl & { colorMatrix: any }) | null = null;
  constructor(private scene: Phaser.Scene, private haze: number) {
    const cam = scene.cameras.main as Phaser.Cameras.Scene2D.Camera & { filters?: { external: any } };
    try {
      const ext = cam.filters!.external;
      const pf = ext.addParallelFilters(); pf.top.addThreshold(0.72, 1); pf.top.addBlur(1, 2, 2, 1.2); pf.blend.blendMode = Phaser.BlendModes.ADD; this.bloom = pf;
      const cm = ext.addColorMatrix(); cm.colorMatrix.saturate(-0.14); cm.colorMatrix.contrast(0.08, true); cm.colorMatrix.brightness(1.02, true); this.grade = cm;
      this.vig = ext.addVignette(0.5, 0.5, 0.75, 0.35, 0x050607);
      this.nvm = ext.addColorMatrix(); this.nvm!.active = false;
      this.painCm = ext.addColorMatrix(); this.painCm!.active = false; this.pain = ext.addBlur(0, 1, 1, 0); this.pain!.active = false;
    } catch { /* filters unavailable (very old GPU): carry on without them */ }
    // fog: two layers of soft noise sliding past each other, under the light map so it only shows where you can see
    if (!scene.textures.exists('fognoise')) scene.textures.addCanvas('fognoise', fogNoise(256));
    this.fog = scene.add.tileSprite(0, 0, 10, 10, 'fognoise').setOrigin(0).setDepth(28).setTint(0xc9ced0).setScrollFactor(1);
    this.fog2 = scene.add.tileSprite(0, 0, 10, 10, 'fognoise').setOrigin(0).setDepth(28).setTint(0xb8bfc2).setScrollFactor(1);
    this.grain = document.createElement('canvas'); this.grain.width = 192; this.grain.height = 108; this.grain.className = 'grain';
    this.gctx = this.grain.getContext('2d')!; document.body.append(this.grain);
    this.fps = document.createElement('div'); this.fps.className = 'fpsc'; document.body.append(this.fps);
    this.tube = document.createElement('div'); this.tube.className = 'nvtube'; (document.getElementById('game') ?? document.body).append(this.tube);   // under the HUD
    this.apply();
  }
  apply() {
    const s = settings;
    if (this.bloom) { this.bloom.active = s.bloom > 0.01; this.bloom.blend.amount = s.bloom * 0.9; }
    if (this.grade) this.grade.active = s.grading;
    if (this.vig) { this.vig.active = s.vignette > 0.01; this.vig.strength = s.vignette; }
    this.fog.setVisible(s.fog > 0.01); this.fog2.setVisible(s.fog > 0.01);
    const nv = this.vision === 'green' || this.vision === 'white';
    if (this.bloom && nv) { this.bloom.active = true; this.bloom.blend.amount = Math.max(0.9, s.bloom * 1.6); }   // lights and muzzle flashes flare under NV
    this.grain.style.display = s.grain > 0.01 || nv ? 'block' : 'none'; this.grain.style.opacity = String(this.vision === 'green' ? 0.5 : this.vision === 'white' ? 0.28 : s.grain * 0.32);
    this.fps.style.display = s.showFps ? 'block' : 'none';
  }
  /**
   * Night vision and thermal (0.6.5). Green: the classic tube, grainy, narrow. White: white phosphor, crisper, wider.
   * Thermal: the world goes dim grey and anything warm glows white (the glow itself is drawn by the raid).
   */
  setVision(v: 'off' | 'green' | 'white' | 'thermal') {
    this.vision = v; const m = this.nvm;
    if (m) {
      m.active = v !== 'off';
      const L = (r: number, g: number, b: number) => [0.3 * r, 0.59 * r, 0.11 * r, 0, 0, 0.3 * g, 0.59 * g, 0.11 * g, 0, 0, 0.3 * b, 0.59 * b, 0.11 * b, 0, 0, 0, 0, 0, 1, 0];
      if (v === 'green') m.colorMatrix.set(L(0.35, 1.9, 0.45)); else if (v === 'white') m.colorMatrix.set(L(1.55, 1.6, 1.7)); else if (v === 'thermal') m.colorMatrix.set(L(0.5, 0.5, 0.52));
    }
    this.tube.className = `nvtube ${v === 'off' ? '' : 'on ' + v}`;
    this.apply();
  }
  /**
   * 0.6.5 feel: aiming narrows your focus (a tighter vignette); badly hurt, the picture blurs and loses colour.
   * Called every frame with ads 0..1 and hurt 0..1.
   */
  feel(ads: number, hurt: number) {
    if (this.vig && settings.vignette > 0.01 && this.vision === 'off') { this.vig.strength = settings.vignette + ads * 0.25; this.vig.radius = 0.75 - ads * 0.12; }
    const h = Math.max(0, hurt - 0.45) / 0.55;
    if (this.pain) { this.pain.active = h > 0.02 && !settings.reduceFlash; this.pain.strength = h * 1.2; this.pain.x = this.pain.y = 1 + h; }
    if (this.painCm) { this.painCm.active = h > 0.02; if (h > 0.02) { this.painCm.colorMatrix.reset(); this.painCm.colorMatrix.saturate(-0.6 * h); } }
  }
  update(dt: number, wind: number) {
    this.t += dt; const cam = this.scene.cameras.main, v = cam.worldView;
    if (settings.fog > 0.01) {
      for (const [f, sp, sc, a] of [[this.fog, 1, 1.0, 1], [this.fog2, -0.6, 0.62, 0.7]] as [Phaser.GameObjects.TileSprite, number, number, number][]) {
        f.setPosition(v.x - 40, v.y - 40).setSize(v.width + 80, v.height + 80).setTileScale(6 * sc, 6 * sc);
        f.setTilePosition((v.x - 40) / (6 * sc) + this.t * (0.6 + wind * 2) * sp, (v.y - 40) / (6 * sc) + this.t * 0.25 * sp);
        f.setAlpha(settings.fog * this.haze * a);
      }
    }
    if ((settings.grain > 0.01 || this.vision === 'green' || this.vision === 'white') && (this.gT += dt) > 0.045) {
      this.gT = 0; const g = this.gctx, im = g.createImageData(192, 108), d = im.data;
      for (let i = 0; i < d.length; i += 4) { const n = (Math.random() * 255) | 0; d[i] = d[i + 1] = d[i + 2] = n; d[i + 3] = 255; }
      g.putImageData(im, 0, 0);
    }
    if (settings.showFps) this.fps.textContent = `${Math.round(this.scene.game.loop.actualFps)} FPS`;
    void PPM;
  }
  destroy() { this.grain.remove(); this.fps.remove(); this.tube.remove(); }
}

/** Soft tileable cloud noise for the fog. */
function fogNoise(n: number) {
  const c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d')!, im = g.createImageData(n, n), d = im.data;
  const grid = (s: number, seed: number) => { const a: number[] = []; let x = seed; for (let i = 0; i < s * s; i++) { x = (x * 1664525 + 1013904223) >>> 0; a.push(x / 4294967296); } return a; };
  const oct = [[4, 0.5, 11], [8, 0.3, 23], [16, 0.2, 37]].map(([s, w, sd]) => ({ s, w, g: grid(s, sd) }));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let v = 0;
    for (const o of oct) {
      const fx = (x / n) * o.s, fy = (y / n) * o.s, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
      const at = (i: number, j: number) => o.g[((j + o.s) % o.s) * o.s + ((i + o.s) % o.s)], sm = (t: number) => t * t * (3 - 2 * t);
      const a = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * sm(tx), b = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * sm(tx);
      v += (a + (b - a) * sm(ty)) * o.w;
    }
    const k = (y * n + x) * 4, al = Math.max(0, Math.min(1, (v - 0.42) * 2.4));
    d[k] = d[k + 1] = d[k + 2] = 255; d[k + 3] = al * al * 120;
  }
  g.putImageData(im, 0, 0); return c;
}
