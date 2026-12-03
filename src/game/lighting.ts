// The look of the view, after the Willamette concept boards: the whole picture is graded for time of day and
// weather, and a soft light map multiplies the scene. Light is full inside your view and falls off toward its
// edges. Outside your view it is as dark as the conditions make it. At night a warm flashlight beam stops at walls.
import Phaser from 'phaser';
import { Conditions } from '../sim/vision';
import { Pt } from '../sim/geom';

const PPM = 96; let RES = 0.5;   // the light map is drawn at reduced resolution (it is soft anyway) and scaled up; set by Lighting detail
export function setLightRes(v: number) { RES = Math.max(0.25, Math.min(1, v)); }
const ch = (c: number, s: number) => (c >> s) & 255;
/** Per-channel max(0, a - b) * k: how much light a fan adds on top of the base. */
function over(a: number, b: number, k = 1): number {
  const f = (s: number) => Math.max(0, Math.min(255, Math.round((ch(a, s) - ch(b, s)) * k)));
  return (f(16) << 16) | (f(8) << 8) | f(0);
}
const scale = (c: number, k: number) => over(c, 0, k);

export class Lighting {
  private map!: Phaser.GameObjects.RenderTexture;   // shown: multiplies the scene
  private src!: Phaser.GameObjects.RenderTexture;   // hidden: where the light is drawn, then blurred into `map`
  private g: Phaser.GameObjects.Graphics;
  private w = 0; private h = 0; private ox = 0; private oy = 0;
  private drops: { x: number; y: number; l: number }[] = [];

  constructor(private scene: Phaser.Scene, public c: Conditions) {
    this.g = scene.make.graphics({}, false).setBlendMode(Phaser.BlendModes.ADD);
    scene.cameras.main.filters.internal.addColorMatrix().colorMatrix.set(c.grade);
    this.resize();
  }

  /** The light map is the size of the visible world area; rebuild it when the window changes. */
  resize() {
    const cam = this.scene.cameras.main, w = Math.ceil((cam.width / cam.zoom + 40) * RES), h = Math.ceil((cam.height / cam.zoom + 40) * RES);
    if (!(w > 0 && h > 0 && w < 8192 && h < 8192)) return;   // never build it at a broken size
    if (this.map?.active && w === this.w && h === this.h) return;
    this.map?.destroy(); this.src?.destroy(); this.w = w; this.h = h;
    this.map = this.scene.add.renderTexture(0, 0, w, h).setOrigin(0).setScale(1 / RES).setDepth(30).setBlendMode(Phaser.BlendModes.MULTIPLY);
    this.src = this.scene.make.renderTexture({ x: 0, y: 0, width: w, height: h }, false).setOrigin(0);
    this.src.enableFilters().filters!.internal.addBlur(0, 1.5, 1.5, 1, 0xffffff, 2);   // soft edges like the concepts
  }

  begin() {
    this.resize(); if (!this.map) return;
    const v = this.scene.cameras.main.worldView;
    this.ox = v.x - 20; this.oy = v.y - 20;
    this.map.setPosition(this.ox, this.oy);
    this.src.clear(); this.src.fill(this.c.outside, 1);
    this.g.clear();
  }

  /**
   * A fan of light from (x, y) to each point of `pts` (metres). Light at the origin is `centre`; at each end it is
   * `edge(i, dist)`, so a view cone can fade toward its sides and its far end. Light adds on top of the darkness.
   */
  fan(x: number, y: number, pts: Pt[], centre: number, edge: (i: number, dist: number) => number) {
    const g = this.g, K = PPM * RES, cx = (x * PPM - this.ox) * RES, cy = (y * PPM - this.oy) * RES;
    let pc = edge(0, Math.hypot(pts[0][0] - x, pts[0][1] - y));
    for (let i = 1; i < pts.length; i++) {
      const nc = edge(i, Math.hypot(pts[i][0] - x, pts[i][1] - y));
      g.fillGradientStyle(centre, pc, nc, nc, 1, 1, 1, 1);
      g.fillTriangle(cx, cy, pts[i - 1][0] * K - this.ox * RES, pts[i - 1][1] * K - this.oy * RES, pts[i][0] * K - this.ox * RES, pts[i][1] * K - this.oy * RES);
      pc = nc;
    }
  }

  /** Your view cone: full light inside, fading over the outer `soft` rays on each side and toward the far end. */
  cone(x: number, y: number, pts: Pt[], softRays: number, range: number, k = 1) {
    const add = over(this.c.inside, this.c.outside, k), n = pts.length;
    this.fan(x, y, pts, add, (i, d) => {
      const side = Math.min(1, Math.min(i, n - 1 - i) / softRays);
      const far = d <= range * this.c.fade ? 1 : Math.max(0, 1 - (d - range * this.c.fade) / (range * (1 - this.c.fade)));
      return scale(add, side * side * (3 - 2 * side) * far);
    });
  }

  /** The ~3 m awareness bubble: nearly as bright as the cone at your feet, fading to the outside level at its edge. */
  ring(x: number, y: number, pts: Pt[], k = 0.85) {
    const add = over(this.c.inside, this.c.outside, k), closed = pts.concat([pts[0]]);
    this.fan(x, y, closed, add, (_i, d) => scale(add, Math.max(0, 1 - Math.pow(d / 3.2, 2.2))));
  }
  /** A round pool of light (awareness bubble, muzzle flash), brightest in the middle. */
  pool(x: number, y: number, pts: Pt[], colour: number) {
    const closed = pts.concat([pts[0]]);
    this.fan(x, y, closed, colour, () => 0);
  }

  /** Flashlight beam: warm, brightest in the middle of the beam and near you, stopped by walls. */
  beam(x: number, y: number, pts: Pt[], range: number, strength = 1) {
    const n = pts.length, col = scale(this.c.torch, strength);
    this.fan(x, y, pts, col, (i, d) => {
      const t = Math.abs(i / (n - 1) - 0.5) * 2, ang = Math.cos(t * Math.PI / 2) ** 1.5;
      return scale(col, ang * Math.max(0, 1 - d / range) ** 1.1);
    });
  }

  end() {
    if (!this.map) return;
    this.src.draw(this.g, 0, 0); this.src.render();
    this.map.clear(); this.map.draw(this.src, 0, 0); this.map.render();
  }

  /** Rain streaks over the visible area (world space, so they move with the camera properly). */
  rain(fx: Phaser.GameObjects.Graphics, dt: number, indoor: [number, number, number, number][] = []) {
    const under = (x: number, y: number) => indoor.some((r) => x > r[0] * PPM && x < r[2] * PPM && y > r[1] * PPM && y < r[3] * PPM);
    if (!this.c.rain) return;
    const v = this.scene.cameras.main.worldView;
    while (this.drops.length < 260) this.drops.push({ x: v.x + Math.random() * v.width, y: v.y + Math.random() * v.height, l: Math.random() });
    fx.lineStyle(2, 0xb8c4d0, 0.22);
    for (const d of this.drops) {
      d.x += 160 * dt; d.y += 1500 * dt; d.l -= dt * 1.4;
      if (d.l <= 0 || d.y > v.bottom + 40 || d.x > v.right + 40) {
        if (d.l <= 0 && !under(d.x, d.y)) fx.strokeCircle(d.x, d.y, 4);   // splash where it lands
        d.x = v.x - 40 + Math.random() * (v.width + 40); d.y = v.y - 40 + Math.random() * v.height; d.l = 0.2 + Math.random() * 0.6;
      }
      if (under(d.x, d.y)) continue;   // under a roof
      fx.lineBetween(d.x, d.y, d.x - 4, d.y - 34);
    }
  }

  destroy() { this.map?.destroy(); this.src?.destroy(); this.g.destroy(); this.scene.cameras?.main?.filters?.internal.clear(); }
}
