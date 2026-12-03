// The Willamette map in the game: data types, a spatial grid for walls and cover, and a streamer that only keeps
// what is near the camera alive (ground chunks, trees, objects, building walls/props/roofs, upper floors and basements).
import Phaser from 'phaser';
import type { Material, Solid } from '../sim/ballistics';
import type { Rect } from '../sim/geom';

export const PPM = 96;
export interface Collider { r: Rect; m: Material; lv?: number; win?: number; tree?: number; wall?: number; prop?: number; vehicle?: number; dumpster?: number; fence?: number; hedge?: number; boarded?: number }
export interface Room { 0: string; 1: number; 2: number; 3: number; 4: number; 5: string }
export interface FloorData { lv: number; name: string; rooms: [string, number, number, number, number, string][]; props: [string, number, number, number, number, string, number][]; stairs: Stair[]; holes: number[][] }
export interface Building { id: string; name: string; x: number; y: number; roof: string; floors: FloorData[]; bounds: Rect }
export interface Stair { r: Rect; lv: number; to: number; label: string; b?: string }
export interface Tree { x: number; y: number; r: number; k: string }
export interface Obj { k: string; x: number; y: number; w: number; h: number; rot: number; x2?: number; y2?: number }
export interface Extract { name: string; kind: 'foot' | 'heli' | 'vehicle' | 'paid' | 'rep'; rule: 'open' | 'holdout' | 'fuel' | 'toll' | 'closed'; r: Rect; hold?: number; item?: string; cost?: number }
export interface SquadDef { id: string; post: [number, number]; members: [number, number, number][]; patrol: [number, number][] }
export interface WorldData {
  w: number; h: number; res: number; mats: string[]; tile: number; roofs: string[]; splat: string;
  buildings: Building[]; colliders: Collider[]; windows: { id: number; r: Rect; broken: boolean; lv?: number }[];
  doors: { id: string; hinge: [number, number]; len: number; closed: number; open: number; start: string; lv?: number }[];
  stairs: Stair[]; trees: Tree[]; objects: Obj[]; zones: { name: string; area: string; rect: Rect }[];
  loot: { name: string; kind: string; x: number; y: number; lv?: number; b?: string }[];
  extracts: Extract[]; spawns: [number, number][]; squads: SquadDef[]; treeKinds: Record<string, number>;
  plants: [number, number, number, number][] | string; plantKinds: Record<string, number>; plantNames: string[]; wildlife?: number; soft?: Record<string, number>;
}

/** Plants ship as base64 int16 quads (kind, x×10, y×10, radius×10) to keep the map file small. */
export function unpackPlants(b64: string): [number, number, number, number][] {
  const bin = atob(b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const a = new Int16Array(u8.buffer), out: [number, number, number, number][] = [];
  for (let i = 0; i < a.length; i += 4) out.push([a[i], a[i + 1], a[i + 2], a[i + 3]]);
  return out;
}

// ------------------------------------------------------------------------------------------------ spatial grid
/** Buckets solids into 8 m cells so "what's near this point" never scans the whole map. */
export class SolidGrid<T extends { r: Rect }> {
  private cells = new Map<number, number[]>(); private stamp: Uint32Array; private tick = 1; readonly items: T[];
  constructor(items: T[], private cell = 8) {
    this.items = items; this.stamp = new Uint32Array(items.length);
    items.forEach((s, i) => {
      const [x0, y0, x1, y1] = s.r;
      for (let cy = Math.floor(y0 / cell); cy <= Math.floor(y1 / cell); cy++) for (let cx = Math.floor(x0 / cell); cx <= Math.floor(x1 / cell); cx++) {
        const k = cy * 4096 + cx; let a = this.cells.get(k); if (!a) this.cells.set(k, (a = [])); a.push(i);
      }
    });
  }
  query(x0: number, y0: number, x1: number, y1: number): T[] {
    const out: T[] = [], c = this.cell; this.tick++;
    if (this.tick === 0xffffffff) { this.stamp.fill(0); this.tick = 1; }
    for (let cy = Math.floor(y0 / c); cy <= Math.floor(y1 / c); cy++) for (let cx = Math.floor(x0 / c); cx <= Math.floor(x1 / c); cx++) {
      const a = this.cells.get(cy * 4096 + cx); if (!a) continue;
      for (const i of a) if (this.stamp[i] !== this.tick) { this.stamp[i] = this.tick; const s = this.items[i]; if (s.r[2] > x0 && s.r[0] < x1 && s.r[3] > y0 && s.r[1] < y1) out.push(s); }
    }
    return out;
  }
}

// ------------------------------------------------------------------------------------------------ ground materials
export const SURFACE: Record<string, string> = {
  asphalt: 'concrete', concrete: 'concrete', f_conc: 'concrete', f_tile: 'concrete', f_lino: 'concrete', f_vinyl: 'concrete', gravel: 'gravel', cobble: 'gravel',
  f_wood: 'wood', f_plank: 'wood', f_carpet: 'carpet', shallow: 'water', deep: 'water', mud: 'mud', plowed: 'mud', ruts: 'mud', f_dirt: 'mud', hop: 'mud',
};
/** How much a material hides someone lying (or crouching) still in it, and how it slows you. */
export const COVER: Record<string, number> = { tall: 0.75, bramble: 0.9, cured: 0.45, stubble: 0.25, plowed: 0.3, vine: 0.4, orchard: 0.15, leaf: 0.1 };
export const SLOW: Record<string, number> = { shallow: 0.55, mud: 0.85, plowed: 0.85, ruts: 0.92, bramble: 0.5, tall: 0.94, cobble: 0.9, deep: 0.3 };

export class Ground {
  splat: Uint8Array | null = null; private SW: number; private SH: number;
  constructor(private W: WorldData) { this.SW = Math.round(W.w / W.res); this.SH = Math.round(W.h / W.res); }
  mat(x: number, y: number): string {
    if (!this.splat) return 'pasture';
    const cx = Math.min(this.SW - 1, Math.max(0, Math.floor(x / this.W.res))), cy = Math.min(this.SH - 1, Math.max(0, Math.floor(y / this.W.res)));
    return this.W.mats[this.splat[cy * this.SW + cx] & 0x7f];
  }
  blocked(x: number, y: number) { return this.mat(x, y) === 'deep'; }
}

// ------------------------------------------------------------------------------------------------ the streamer
const CH = 512;                                  // ground chunk, px (5.33 m)
const TREE_BASE: Record<string, number> = { maple: 3.0, oak: 4.2, cottonwood: 4.6, willow: 4.0, hazel: 2.2, fir: 3.0, vine: 0.7 };
const PROP_COL: Record<string, [number, number]> = { F: [0x5b4a3a, 0x2a2018], X: [0x8a877e, 0x3a3832], S: [0xa07848, 0x5a3a10], W: [0x6a5a44, 0x3a2a18], L: [0x5b4a3a, 0x2a2018], V: [0x6e7066, 0x2a2c28], D: [0x4d6e6a, 0x1e3230] };

/** A plant near you: it sways when pushed and hides whoever is in it. */
export interface Plant { k: string; x: number; y: number; r: number; img: Phaser.GameObjects.Image; rot: number; sc: number; wob: number; vel: number; touched: boolean }
const PLANT_BASE: Record<string, number> = { bush: 1.0, bramble: 1.6, fern: 0.55, weeds: 0.6, sapling: 1.2, snag: 0.7, grass: 0.8, wheat: 0.75 };
/** How a plant slows you and hides you (standing / crouched / prone use different shares of it). */
export const PLANT: Record<string, { slow: number; hide: number; tall: boolean }> = {
  bramble: { slow: 0.6, hide: 0.9, tall: true }, bush: { slow: 0.95, hide: 0.65, tall: true }, sapling: { slow: 0.97, hide: 0.45, tall: true },
  grass: { slow: 1, hide: 0.6, tall: true }, wheat: { slow: 1, hide: 0.55, tall: true },
  weeds: { slow: 0.95, hide: 0.55, tall: false }, fern: { slow: 0.95, hide: 0.45, tall: false }, snag: { slow: 1, hide: 0.1, tall: false },
};
interface BLive { g: Phaser.GameObjects.Graphics; roof: Phaser.GameObjects.TileSprite | null; edge: Phaser.GameObjects.Graphics | null; up: Phaser.GameObjects.Container | null }

export class Streamer {
  private worker: Worker; private chunks = new Map<string, { img: Phaser.GameObjects.Image | null; used: number; key?: string }>(); private gen = 0; private pending = new Set<string>();
  private trees: Map<number, Tree[]> = new Map(); private liveTrees = new Map<Tree, Phaser.GameObjects.Image>(); private shadows = new Map<Tree, Phaser.GameObjects.Image>();
  private objs: Map<number, Obj[]> = new Map(); private liveObj = new Map<number, { g: Phaser.GameObjects.Graphics; imgs: Phaser.GameObjects.Image[] }>();
  private liveB = new Map<Building, BLive>(); private walls = new Map<Building, Collider[]>();
  private plants: Map<number, [number, number, number, number][]> = new Map(); private livePlants = new Map<[number, number, number, number], Plant>();
  frame = 0; ready = false; onReady?: () => void; density = 1; wind = 0; windOn = true; shadowsOn = true; private windT = 0; private gust = 0;
  constructor(private s: Phaser.Scene, private W: WorldData, private ground: Ground, base: string) {
    const B = 32, key = (x: number, y: number) => Math.floor(y / B) * 1000 + Math.floor(x / B);
    for (const t of W.trees) { const k = key(t.x, t.y); let a = this.trees.get(k); if (!a) this.trees.set(k, (a = [])); a.push(t); }
    if (typeof W.plants === 'string') W.plants = unpackPlants(W.plants);
    for (const p of W.plants) { const k = key(p[1] / 10, p[2] / 10); let a = this.plants.get(k); if (!a) this.plants.set(k, (a = [])); a.push(p); }
    for (const o of W.objects) { const k = key(o.x, o.y); let a = this.objs.get(k); if (!a) this.objs.set(k, (a = [])); a.push(o); }
    for (const b of W.buildings) {
      const [x0, y0, x1, y1] = b.bounds;
      this.walls.set(b, W.colliders.filter((c) => c.wall && c.r[0] >= x0 - 0.3 && c.r[2] <= x1 + 0.3 && c.r[1] >= y0 - 0.3 && c.r[3] <= y1 + 0.3));
    }
    this.worker = new Worker(new URL('./ground.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent) => {
      const m = e.data;
      if (m.type === 'ready') { this.ground.splat = m.splat; this.ready = true; this.onReady?.(); return; }
      if (m.type === 'chunk') {
        this.pending.delete(m.id); const c = this.chunks.get(m.id); if (!c) { (m.bmp as ImageBitmap).close(); return; }
        if (c.img) { c.img.destroy(); if (c.key) this.s.textures.remove(c.key); }
        // a fresh texture name every time: reusing a name after removing it can show a stale picture from the GPU cache
        const tk = `gc_${m.id}_${++this.gen}`, bmp = m.bmp as ImageBitmap;
        // upload through a canvas: some browsers ignore WebGL's flip setting for ImageBitmaps, which drew chunks upside down
        const cv = document.createElement('canvas'); cv.width = bmp.width; cv.height = bmp.height; cv.getContext('2d')!.drawImage(bmp, 0, 0); bmp.close();
        this.s.textures.addCanvas(tk, cv); c.key = tk;
        const [cx, cy] = m.id.split('_').map(Number); c.img = this.s.add.image(cx * CH, cy * CH, tk).setOrigin(0).setDepth(0);
      }
    };
    this.worker.postMessage({ type: 'init', base, splat: W.splat, mats: W.mats, tile: W.tile, res: W.res, w: W.w, h: W.h, ppm: PPM, soft: W.mats.map((m) => W.soft?.[m] ?? 0.6) });
  }
  destroy() {
    this.worker.terminate();
    for (const c of this.chunks.values()) { c.img?.destroy(); if (c.key && this.s.textures.exists(c.key)) this.s.textures.remove(c.key); }
  }

  /** Keep what's around the camera (cx, cy in metres; view half-size hw, hh) alive; let the rest go. */
  update(cam: Phaser.Cameras.Scene2D.Camera, px: number, py: number, lv: number) {
    this.frame++;
    const v = cam.worldView, m = 2 * CH;
    const c0 = Math.max(0, Math.floor((v.x - m) / CH)), c1 = Math.min(Math.ceil(this.W.w * PPM / CH) - 1, Math.floor((v.right + m) / CH));
    const r0 = Math.max(0, Math.floor((v.y - m) / CH)), r1 = Math.min(Math.ceil(this.W.h * PPM / CH) - 1, Math.floor((v.bottom + m) / CH));
    // nearest-first so the screen fills from the middle
    const want: [string, number][] = [];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const id = `${c}_${r}`, ch = this.chunks.get(id);
      if (ch) { ch.used = this.frame; continue; }
      want.push([id, Math.hypot((c + 0.5) * CH - v.centerX, (r + 0.5) * CH - v.centerY)]);
    }
    want.sort((a, b) => a[1] - b[1]);
    for (const [id] of want) {
      if (this.pending.size > 6) break;
      this.chunks.set(id, { img: null, used: this.frame }); this.pending.add(id);
      const [c, r] = id.split('_').map(Number); this.worker.postMessage({ type: 'chunk', id, cx: c, cy: r, size: CH });
    }
    if (this.chunks.size > 90) {
      const old = [...this.chunks.entries()].filter(([id, c]) => c.used < this.frame - 30 && !this.pending.has(id)).sort((a, b) => a[1].used - b[1].used);
      for (const [id, c] of old.slice(0, this.chunks.size - 70)) { c.img?.destroy(); if (c.key && this.s.textures.exists(c.key)) this.s.textures.remove(c.key); this.chunks.delete(id); }
    }
    if (this.frame % 10 === 5) this.streamPlants(px, py);
    if (this.frame % 10 === 0) { this.streamTrees(px, py); this.streamObjects(px, py); this.streamBuildings(px, py); }
    // crowns fade when you're under them, roofs when you're inside
    for (const [t, img] of this.liveTrees) if (t.k !== 'vine') img.setRotation(((t.x * 13 + t.y * 7) % 6.28) + Math.sin(this.windT * 0.9 + t.x) * 0.012 * (1 + this.wind * 2)).setAlpha(Phaser.Math.Linear(img.alpha, Math.hypot(px - t.x, py - t.y) < t.r * 0.9 ? 0.25 : 0.96, 0.15));
    for (const [b, L] of this.liveB) {
      const inside = px > b.bounds[0] && px < b.bounds[2] && py > b.bounds[1] && py < b.bounds[3];
      const a = inside || lv !== 0 ? 0 : 1;
      if (L.roof) { L.roof.setAlpha(Phaser.Math.Linear(L.roof.alpha, a, 0.18)); L.edge!.setAlpha(L.roof.alpha); }
      const up = b.floors.find((f) => f.lv === lv && lv !== 0);
      if (up && inside && !L.up) L.up = this.drawUpper(b, up);
      if (L.up && (!inside || lv === 0)) { L.up.destroy(); L.up = null; }
    }
  }

  private near<T>(map: Map<number, T[]>, px: number, py: number, R: number, f: (t: T) => void) {
    const B = 32;
    for (let by = Math.floor((py - R) / B); by <= Math.floor((py + R) / B); by++) for (let bx = Math.floor((px - R) / B); bx <= Math.floor((px + R) / B); bx++) map.get(by * 1000 + bx)?.forEach(f);
  }
  private streamTrees(px: number, py: number) {
    const keep = new Set<Tree>();
    this.near(this.trees, px, py, 44, (t) => {
      if (Math.abs(t.x - px) > 44 || Math.abs(t.y - py) > 36) return; keep.add(t);
      if (this.liveTrees.has(t)) return;
      const n = this.W.treeKinds[t.k] || 1, v = Math.floor(Math.abs(t.x * 13.7 + t.y * 7.1)) % n, key = `tr_${t.k}_${v}`;
      const rot = (t.x * 13 + t.y * 7) % 6.28, sc = t.r / (TREE_BASE[t.k] ?? 3);
      // the crown's shadow falls down and to the right on the ground (and on whatever is under it)
      const sh = this.s.add.image((t.x + t.r * 0.18) * PPM, (t.y + t.r * 0.26) * PPM, key).setDepth(t.k === 'vine' ? 6 : 9).setRotation(rot).setScale(sc).setTint(0x000000).setAlpha(t.k === 'vine' ? 0.25 : 0.32).setVisible(this.shadowsOn);
      const img = this.s.add.image(t.x * PPM, t.y * PPM, key).setDepth(t.k === 'vine' ? 7 : 22).setRotation(rot).setScale(sc);
      this.liveTrees.set(t, img); this.shadows.set(t, sh);
    });
    for (const [t, img] of this.liveTrees) if (!keep.has(t)) { img.destroy(); this.shadows.get(t)?.destroy(); this.shadows.delete(t); this.liveTrees.delete(t); }
  }
  /** Tree shadows on or off (quality setting). */
  setShadows(on: boolean) { this.shadowsOn = on; for (const sh of this.shadows.values()) sh.setVisible(on); }
  private streamPlants(px: number, py: number) {
    const keep = new Set<[number, number, number, number]>();
    this.near(this.plants, px, py, 40, (p) => {
      if (this.density < 1 && ((p[1] * 73 + p[2] * 37) % 100) / 100 >= this.density) return;   // quality setting thins plants
      const x = p[1] / 10, y = p[2] / 10; if (Math.abs(x - px) > 40 || Math.abs(y - py) > 30) return; keep.add(p);
      if (this.livePlants.has(p)) return;
      const k = this.W.plantNames[p[0]], r = p[3] / 10, n = this.W.plantKinds[k] || 1, v = (p[1] * 7 + p[2] * 13) % n, rot = ((p[1] * 31 + p[2] * 17) % 628) / 100, sc = r / (PLANT_BASE[k] ?? 1);
      const img = this.s.add.image(x * PPM, y * PPM, `pl_${k}_${v}`).setDepth(12).setRotation(rot).setScale(sc);
      this.livePlants.set(p, { k, x, y, r, img, rot, sc, wob: 0, vel: 0, touched: false });
    });
    for (const [p, pl] of this.livePlants) if (!keep.has(p)) { pl.img.destroy(); this.livePlants.delete(p); }
  }
  /** The plant you're standing in (the densest one), if any. */
  plantAt(x: number, y: number): Plant | null {
    let best: Plant | null = null;
    for (const pl of this.livePlants.values()) if (Math.abs(pl.x - x) < pl.r && Math.abs(pl.y - y) < pl.r && Math.hypot(pl.x - x, pl.y - y) < pl.r * 0.85 && (!best || PLANT[pl.k].hide > PLANT[best.k].hide)) best = pl;
    return best;
  }
  /** Tall plants a line passes through within `last` metres of its end (used for hiding a crouched or prone player). */
  plantsOnLine(x0: number, y0: number, x1: number, y1: number, last = 10): Plant[] {
    const out: Plant[] = [], dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1;
    for (const pl of this.livePlants.values()) {
      if (!PLANT[pl.k].tall) continue;
      const t = ((pl.x - x0) * dx + (pl.y - y0) * dy) / (L * L); if (t < 0 || t > 1 || (1 - t) * L > last) continue;
      if (Math.hypot(x0 + dx * t - pl.x, y0 + dy * t - pl.y) < pl.r * 0.8) out.push(pl);
    }
    return out;
  }
  /** Plants a bullet passes through (for leaves knocked loose). */
  plantsHit(x0: number, y0: number, a: number, len: number): [number, number][] {
    const out: [number, number][] = [], c = Math.cos(a), s = Math.sin(a);
    for (const pl of this.livePlants.values()) {
      const t = (pl.x - x0) * c + (pl.y - y0) * s; if (t < 0 || t > len) continue;
      if (Math.abs(-(pl.x - x0) * s + (pl.y - y0) * c) < pl.r * 0.8) out.push([x0 + c * t, y0 + s * t]);
    }
    return out;
  }
  /** Spring the plants you (or anyone at the given points) push through; see-through while you're inside. */
  animatePlants(dt: number, movers: [number, number, number][], px: number, py: number) {
    // wind: a slow swell with gusts that roll across the valley
    this.windT += dt; this.gust = Math.max(0, this.gust - dt * 0.4); if (Math.random() < dt * 0.08) this.gust = 0.6 + Math.random() * 0.6;
    this.wind = this.windOn ? 0.25 + 0.15 * Math.sin(this.windT * 0.5) + this.gust : 0;
    for (const pl of this.livePlants.values()) {
      const sway = Math.sin(this.windT * (2.2 + (pl.x % 1)) + pl.x * 0.35 + pl.y * 0.2) * this.wind * (pl.k === 'grass' || pl.k === 'wheat' ? 0.09 : 0.035);
      for (const [mx, my, sp] of movers) {
        if (Math.abs(mx - pl.x) < pl.r && Math.abs(my - pl.y) < pl.r && Math.hypot(mx - pl.x, my - pl.y) < pl.r && sp > 0.2) pl.vel += (Math.random() - 0.5) * sp * 9 * dt * 10;
      }
      pl.vel += (-pl.wob * 60 - pl.vel * 6) * dt; pl.wob += pl.vel * dt;
      pl.img.setRotation(pl.rot + pl.wob * 0.25 + sway).setScale(pl.sc * (1 - Math.abs(pl.wob) * 0.12), pl.sc * (1 + Math.abs(pl.wob) * 0.06));
      const inside = Math.hypot(px - pl.x, py - pl.y) < pl.r * 0.9 && PLANT[pl.k].tall;
      pl.img.setAlpha(Phaser.Math.Linear(pl.img.alpha, inside ? 0.5 : 1, 0.2));
    }
  }
  private streamObjects(px: number, py: number) {
    const B = 32, want = new Set<number>();
    for (let by = Math.floor((py - 48) / B); by <= Math.floor((py + 48) / B); by++) for (let bx = Math.floor((px - 56) / B); bx <= Math.floor((px + 56) / B); bx++) {
      const k = by * 1000 + bx; if (!this.objs.has(k)) continue; want.add(k);
      if (!this.liveObj.has(k)) {
        const g = this.s.add.graphics().setDepth(6), imgs: Phaser.GameObjects.Image[] = [];
        for (const o of this.objs.get(k)!) {
          const key = spriteKey(o);
          if (key && this.s.textures.exists(key)) {
            const car = /sedan|pickup|burned/.test(o.k), turn = car && o.w > o.h ? 90 : 0;
            imgs.push(this.s.add.image(o.x * PPM, o.y * PPM, key).setRotation(((o.rot + turn) * Math.PI) / 180).setDepth(o.k === 'foxhole' || o.k === 'grave' ? 5 : 7));
          } else drawObj(g, o);
        }
        this.liveObj.set(k, { g, imgs });
      }
    }
    for (const [k, L] of this.liveObj) if (!want.has(k)) { L.g.destroy(); L.imgs.forEach((i) => i.destroy()); this.liveObj.delete(k); }
  }
  private streamBuildings(px: number, py: number) {
    for (const b of this.W.buildings) {
      const [x0, y0, x1, y1] = b.bounds, d = Math.max(x0 - px, 0, px - x1) + Math.max(y0 - py, 0, py - y1), L = this.liveB.get(b);
      if (d < 50 && !L) this.liveB.set(b, this.drawBuilding(b));
      else if (d > 70 && L) { L.g.destroy(); L.roof?.destroy(); L.edge?.destroy(); L.up?.destroy(); this.liveB.delete(b); }
    }
  }
  private drawBuilding(b: Building): BLive {
    const g = this.s.add.graphics().setDepth(8), f = b.floors[0];
    drawProps(g, f.props); drawStairs(g, f.stairs); drawWalls(g, this.walls.get(b)!.filter((c) => !c.lv));
    for (const h of f.holes) g.fillStyle(0x3c5a5a, 0.35).fillRect(h[0] * PPM, h[1] * PPM, h[2] * PPM, h[3] * PPM);
    let roof: Phaser.GameObjects.TileSprite | null = null, edge: Phaser.GameObjects.Graphics | null = null;
    if (b.roof !== 'none') {
      const [x0, y0, x1, y1] = b.bounds, w = (x1 - x0) * PPM + 24, h = (y1 - y0) * PPM + 24;
      roof = this.s.add.tileSprite(x0 * PPM - 12, y0 * PPM - 12, w, h, 'mat_' + b.roof).setOrigin(0).setDepth(20);
      roof.tilePositionX = (b.x * 37) % 576; roof.tilePositionY = (b.y * 53) % 576;
      edge = this.s.add.graphics().setDepth(20);
      edge.lineStyle(6, 0x1a1a18, 0.9).strokeRect(x0 * PPM - 12, y0 * PPM - 12, w, h);
      const ridgeH = w > h; edge.lineStyle(5, 0x000000, 0.25);
      if (b.roof !== 'r_tar') { if (ridgeH) edge.lineBetween(x0 * PPM, (y0 + y1) / 2 * PPM, x1 * PPM, (y0 + y1) / 2 * PPM); else edge.lineBetween((x0 + x1) / 2 * PPM, y0 * PPM, (x0 + x1) / 2 * PPM, y1 * PPM); }
      edge.fillStyle(0x000000, 0.18).fillRect(x0 * PPM - 12, y0 * PPM - 12, w, 14);
      for (const ho of f.holes) { edge.fillStyle(0x14161a, 1).fillRect(ho[0] * PPM, ho[1] * PPM, ho[2] * PPM, ho[3] * PPM); }
    }
    return { g, roof, edge, up: null };
  }
  /** An upper floor (or basement): its own floors, walls and props over everything; a basement blacks out the world. */
  private drawUpper(b: Building, f: FloorData) {
    const c = this.s.add.container(0, 0).setDepth(24), [x0, y0, x1, y1] = b.bounds;
    if (f.lv < 0) {
      const bl = this.s.add.graphics(); bl.fillStyle(0x050506, 1);
      const E = 4000; bl.fillRect(x0 * PPM - E, y0 * PPM - E, (x1 - x0) * PPM + 2 * E, E); bl.fillRect(x0 * PPM - E, y1 * PPM, (x1 - x0) * PPM + 2 * E, E);
      bl.fillRect(x0 * PPM - E, y0 * PPM, E, (y1 - y0) * PPM); bl.fillRect(x1 * PPM, y0 * PPM, E, (y1 - y0) * PPM); bl.fillRect(x0 * PPM, y0 * PPM, (x1 - x0) * PPM, (y1 - y0) * PPM); c.add(bl);
    } else { const sh = this.s.add.graphics(); sh.fillStyle(0x000000, 0.45).fillRect(x0 * PPM - 2000, y0 * PPM - 2000, (x1 - x0) * PPM + 4000, (y1 - y0) * PPM + 4000); c.add(sh); }
    for (const [, x, y, w, h, m] of f.rooms) c.add(this.s.add.tileSprite(x * PPM, y * PPM, w * PPM, h * PPM, 'mat_' + m).setOrigin(0));
    const g = this.s.add.graphics(); drawProps(g, f.props); drawStairs(g, f.stairs); drawWalls(g, this.walls.get(b)!.filter((w) => (w.lv ?? 0) === f.lv)); c.add(g);
    return c;
  }
  /** Which trees, near the player, have crowns overhead (for hiding). */
  crownOver(x: number, y: number) { for (const [t] of this.liveTrees) if (t.k !== 'vine' && Math.hypot(x - t.x, y - t.y) < t.r * 0.8) return true; return false; }
}

// ------------------------------------------------------------------------------------------------ drawing helpers
export function drawWalls(g: Phaser.GameObjects.Graphics, walls: Collider[]) {
  for (const w of walls) {
    const [x0, y0, x1, y1] = w.r, ext = w.m === 'brick';
    g.fillStyle(ext ? 0x3a3530 : 0x58524a, 1).fillRect(x0 * PPM - 2, y0 * PPM - 2, (x1 - x0) * PPM + 4, (y1 - y0) * PPM + 4);
    g.fillStyle(ext ? 0x6a6258 : 0x8a8274, 1).fillRect(x0 * PPM, y0 * PPM, (x1 - x0) * PPM, Math.min(4, (y1 - y0) * PPM));
  }
}
function drawStairs(g: Phaser.GameObjects.Graphics, st: Stair[]) {
  for (const s of st) {
    const [x0, y0, x1, y1] = s.r, w = x1 - x0, h = y1 - y0; g.fillStyle(0x4c3e30, 1).fillRect(x0 * PPM, y0 * PPM, w * PPM, h * PPM);
    const n = Math.round(Math.max(w, h) / 0.26);
    for (let i = 0; i < n; i++) {
      if (h >= w) { const yy = (y0 + h * i / n) * PPM; g.fillStyle(0x2e241a, 1).fillRect(x0 * PPM, yy, w * PPM, 4); g.fillStyle(0x7a6048, 1).fillRect(x0 * PPM, yy + 5, w * PPM, 2); }
      else { const xx = (x0 + w * i / n) * PPM; g.fillStyle(0x2e241a, 1).fillRect(xx, y0 * PPM, 4, h * PPM); }
    }
    if (s.to < s.lv) g.fillStyle(0x000000, 0.4).fillRect(x0 * PPM, y0 * PPM, w * PPM, h * PPM);
  }
}
function drawProps(g: Phaser.GameObjects.Graphics, props: FloorData['props']) {
  let seed = 1; const rr = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (const [c, x, y, w, h, lab, round] of props) {
    const X = x * PPM, Y = y * PPM, Wd = w * PPM, Hd = h * PPM;
    if (c === 'D') {
      const col = lab.includes('moss') ? 0x46602e : lab.includes('mould') ? 0x283028 : lab.includes('water') || lab.includes('leak') ? 0x2a3c42 : lab.includes('drag') ? 0x4a1a14 : 0xb8b4a8;
      for (let i = 0; i < Math.max(4, w * h * 3); i++) g.fillStyle(col, 0.25).fillEllipse(X + rr() * Wd, Y + rr() * Hd, 20 + rr() * 60, 14 + rr() * 40);
      continue;
    }
    if (lab === 'rug') { g.fillStyle(0x783628, 1).fillRect(X, Y, Wd, Hd); g.lineStyle(4, 0xc8aa6e, 1).strokeRect(X + 10, Y + 10, Wd - 20, Hd - 20); continue; }
    g.fillStyle(0x000000, 0.28).fillRoundedRect(X + 6, Y + 8, Wd, Hd, round ? Math.min(Wd, Hd) / 2 : 3);
    const [f, s] = PROP_COL[c] ?? PROP_COL.F;
    if (round) { g.fillStyle(0x5c4630, 1).fillEllipse(X + Wd / 2, Y + Hd / 2, Wd, Hd); g.lineStyle(2, 0x281e14, 1).strokeEllipse(X + Wd / 2, Y + Hd / 2, Wd, Hd); continue; }
    if (c === 'S' && !lab) {                                                            // a set table
      g.fillStyle(0xc4baa4, 1).fillRoundedRect(X, Y, Wd, Hd, 3);
      for (let i = 0; i < 4; i++) { const cx = X + Wd * ((i % 2) * 0.6 + 0.2), cy = Y + Hd * (Math.floor(i / 2) * 0.6 + 0.2); g.fillStyle(0xe8e4d8, 1).fillCircle(cx, cy, 12); g.fillStyle(0x78a0b0, 1).fillCircle(cx + 18, cy - 2, 5); }
      continue;
    }
    if (/counter|bar|grill|till/.test(lab)) { g.fillStyle(0x96928a, 1).fillRect(X, Y, Wd, Hd); g.fillStyle(0xbeb8ae, 1).fillRect(X, Y, Wd, 4); g.lineStyle(3, 0x3c3a36, 1).strokeRect(X, Y, Wd, Hd); continue; }
    if (/fridge|freezer|walk-in|boiler|panel|tub|toilet|sink/.test(lab)) { g.fillStyle(0xc8c6be, 1).fillRoundedRect(X, Y, Wd, Hd, lab === 'tub' || lab === 'toilet' ? 14 : 3); g.fillStyle(0xa8acaa, 1).fillRoundedRect(X + 6, Y + 6, Wd - 12, Hd - 12, 8); continue; }
    if (/shelf|rack|boxes|canned|archive|parts|cases|PO/.test(lab)) {
      g.fillStyle(0x6e6858, 1).fillRect(X, Y, Wd, Hd); const n = Math.max(2, Math.floor(Wd / 30));
      for (let i = 0; i < n; i++) g.fillStyle(rr() > 0.35 ? 0x9a8260 : 0x5a564e, 1).fillRect(X + 4 + i * (Wd - 8) / n, Y + 4, (Wd - 8) / n - 3, Hd - 8);
      g.lineStyle(2, 0x2e2c28, 1).strokeRect(X, Y, Wd, Hd); continue;
    }
    if (/cot|stretcher|bed/.test(lab) || (c === 'F' && w > 1.3 && h > 1.6)) {
      g.fillStyle(lab === 'cot' || lab === 'stretcher' ? 0x545a46 : 0x5b4a3a, 1).fillRect(X, Y, Wd, Hd); g.fillStyle(lab === 'stretcher' ? 0xaa9682 : 0x968f80, 1).fillRect(X + 6, Y + 6, Wd - 12, Hd - 12);
      if (lab === 'stretcher') for (let i = 0; i < 5; i++) g.fillStyle(0x6e2822, 0.8).fillEllipse(X + 20 + rr() * (Wd - 40), Y + 10 + rr() * (Hd - 20), 18, 12);
      continue;
    }
    if (c === 'S') { g.fillStyle(0x6e5440, 1).fillRoundedRect(X, Y, Wd, Hd, 4); for (let i = 0; i < Math.max(3, w * h * 6); i++) g.fillStyle([0xc8beaa, 0xb43c32, 0x3c5a96, 0xdcb43c][Math.floor(rr() * 4)], 1).fillRect(X + rr() * (Wd - 12), Y + rr() * (Hd - 8), 12, 8); continue; }
    if (c === 'W') {
      if (/sandbag/.test(lab)) { for (let i = 0; i < Wd / 40; i++) g.fillStyle(0x968460, 1).fillRoundedRect(X + i * 40, Y, 38, Hd, 10); continue; }
      if (/flag/.test(lab)) { g.fillStyle(0xaa2822, 1).fillRect(X, Y, Wd, Hd); g.fillStyle(0xdcbe3c, 1).fillRect(X, Y, Wd, Hd * 0.3); continue; }
      g.fillStyle(0x545a46, 1).fillRect(X, Y, Wd, Hd); g.lineStyle(2, 0x262a20, 1).strokeRect(X, Y, Wd, Hd); continue;
    }
    g.fillStyle(f, 1).fillRoundedRect(X, Y, Wd, Hd, 3); g.lineStyle(2, s, 1).strokeRoundedRect(X, Y, Wd, Hd, 3);
    g.fillStyle(0xffffff, 0.08).fillRect(X + 3, Y + 3, Wd - 6, 3);
  }
}
/** Story spots and vehicles drawn from baked sprites (lit and shadowed) instead of flat shapes. */
export const PROP_SPRITES = ['tarp', 'bedroll', 'firering', 'grave', 'blind', 'drone', 'bag', 'foxhole', 'sign', 'mailbox', 'bones', 'haybale', 'burned', 'sedan', 'pickup'];
export function spriteKey(o: Obj): string | null {
  if (o.k === 'sedan' || o.k === 'pickup') return `pr_${o.k}_${Math.floor(Math.abs(o.x * 7 + o.y * 3)) % 5}`;
  return PROP_SPRITES.includes(o.k) ? `pr_${o.k}` : null;
}
export function drawObj(g: Phaser.GameObjects.Graphics, o: Obj) {
  if (o.k === 'cross') return;
  const X = o.x * PPM, Y = o.y * PPM, w = o.w * PPM, h = o.h * PPM, a = (o.rot * Math.PI) / 180;
  const box = (col: number, ww = w, hh = h, dx = 0, dy = 0, al = 1) => {
    const c = Math.cos(a), s = Math.sin(a), pts = [[-ww / 2 + dx, -hh / 2 + dy], [ww / 2 + dx, -hh / 2 + dy], [ww / 2 + dx, hh / 2 + dy], [-ww / 2 + dx, hh / 2 + dy]].map(([px, py]) => new Phaser.Math.Vector2(X + px * c - py * s, Y + px * s + py * c));
    g.fillStyle(col, al).fillPoints(pts, true);
  };
  switch (o.k) {
    case 'tie': box(0x4a3a2c); return;
    case 'hoppole': g.fillStyle(0x000000, 0.25).fillCircle(X + 8, Y + 10, 12); g.fillStyle(0x6e5c44, 1).fillCircle(X, Y, 12); g.fillStyle(0x3c3024, 1).fillCircle(X, Y, 6); g.lineStyle(1.5, 0xb4b0a4, 0.35).lineBetween(X, Y - 384, X, Y + 384); return;
    case 'sedan': case 'pickup': {
      const col = [0x6a7078, 0x7a2e28, 0x2e3e5a, 0xb0aca0, 0x3c4a36][Math.floor(Math.abs(o.x * 7 + o.y)) % 5];
      box(0x000000, w + 10, h + 10, 6, 8, 0.3); box(col); box(0x1c2226, w * 0.8, h * (o.k === 'pickup' ? 0.18 : 0.22), 0, -h * 0.12); box(0x1c2226, w * 0.8, h * 0.14, 0, h * 0.2);
      if (o.k === 'pickup') box(0x3a3a38, w * 0.86, h * 0.36, 0, h * 0.28); return;
    }
    case 'burned': case 'wreck_truck': case 'wreck_apc': case 'apc': box(0x000000, w + 10, h + 10, 6, 8, 0.3); box(o.k === 'apc' || o.k === 'wreck_apc' ? 0x4e5440 : 0x2a2622); box(0x1a1816, w * 0.6, h * 0.5, 0, 0, 0.7); return;
    case 'tractor': box(0x2a2622, w + 8, h + 8, 6, 6, 0.3); box(0x3c6a30); box(0x1c1c1c, w * 1.1, h * 0.2, 0, h * 0.32); return;
    case 'railcar': box(0x000000, w + 8, h + 8, 6, 8, 0.3); box(0x7a4a30); box(0x5a3422, w * 0.8, h * 0.9); return;
    case 'silo': case 'bin': g.fillStyle(0x000000, 0.3).fillCircle(X + 8, Y + 10, w / 2); g.fillStyle(0xa8a294, 1).fillCircle(X, Y, w / 2); g.lineStyle(4, 0x6a665c, 1).strokeCircle(X, Y, w / 2); g.fillStyle(0x8a8478, 1).fillCircle(X, Y, w / 6); return;
    case 'shed': case 'booth': case 'trailer': box(0x000000, w + 12, h + 12, 8, 10, 0.3); box(o.k === 'trailer' ? 0xb4b0a4 : 0x6e6a62); box(0x000000, w, h * 0.06, 0, 0, 0.2); return;
    case 'hesco': box(0x000000, w + 8, h + 8, 6, 8, 0.3); box(0x8a7e5a); box(0xa8996c, w * 0.8, h * 0.8); return;
    case 'sandbag': box(0x968460); return;
    case 'jersey': box(0x000000, w + 6, h + 6, 4, 6, 0.3); box(0xb0aca0); return;
    case 'lumber': box(0x000000, w + 8, h + 8, 6, 8, 0.3); box(0x9a7a50); for (let i = -2; i <= 2; i++) box(0x7a5c3a, w, 3, 0, i * h / 5); return;
    case 'haybale': g.fillStyle(0x000000, 0.3).fillCircle(X + 6, Y + 8, w / 2); g.fillStyle(0xc8a858, 1).fillCircle(X, Y, w / 2); g.lineStyle(3, 0x9a7e3c, 1).strokeCircle(X, Y, w / 3); return;
    case 'dumpster': box(0x000000, w + 8, h + 8, 6, 8, 0.3); box(0x2e4a36); box(0x24382a, w * 0.9, h * 0.1, 0, -h * 0.2); return;
    case 'pump': box(0x9a3a2e); return;
    case 'gazebo': g.fillStyle(0x000000, 0.25).fillCircle(X + 10, Y + 12, w / 2); g.fillStyle(0xe0dcd0, 1).fillCircle(X, Y, w / 2); g.fillStyle(0x8a8274, 1).fillCircle(X, Y, w / 2.6); return;
    case 'covered_bridge': {
      const x0 = X - w / 2, y0 = Y - h / 2; g.fillStyle(0x7a3428, 1).fillRect(x0, y0 - 14, w, 24); g.fillRect(x0, y0 + h - 10, w, 24);
      for (let xx = x0 + 40; xx < x0 + w; xx += 230) { g.fillStyle(0x50402c, 1).fillRect(xx - 10, y0 - 18, 20, 32); g.fillRect(xx - 10, y0 + h - 14, 20, 32); }
      return;
    }
    case 'rail_bridge': box(0x2a2a2a, w, 18, 0, -h / 2); box(0x2a2a2a, w, 18, 0, h / 2); for (let i = -6; i <= 6; i++) box(0x3a3a3a, 10, h, i * w / 13, 0); return;
    case 'overpass': box(0x8a8a86, w, 16, 0, -h / 2); box(0x8a8a86, w, 16, 0, h / 2); return;
    case 'clothesline': box(0xb4b0a4, w, 3); for (let i = 0; i < 3; i++) box(0xa8a69c, 50, 70, -w / 3 + i * w / 3, 30); return;
    case 'canopy_gas': return;
    case 'firering': g.fillStyle(0x2a2420, 1).fillCircle(X, Y, w / 2); g.lineStyle(10, 0x6e6a62, 1).strokeCircle(X, Y, w / 2); g.fillStyle(0x141210, 1).fillCircle(X, Y, w / 3.2); return;
    case 'bedroll': box(0x4a5a3a); box(0x3a4a2c, w, h * 0.3, 0, -h * 0.35); return;
    case 'tarp': box(0x000000, w + 10, h + 10, 8, 10, 0.25); box(0x3e5a4a, w, h, 0, 0, 0.92); box(0x2e4a3a, 4, h, 0, 0); return;
    case 'blind': box(0x000000, w + 10, h + 10, 8, 10, 0.3); box(0x5a4a34); box(0x3e5236, w * 0.9, h * 0.9, 0, 0, 0.8); return;
    case 'grave': box(0x4a3a2a); box(0x5a4632, w * 0.8, h * 0.85); return;
    case 'cross': box(0xb8b0a0, w, 8); box(0xb8b0a0, 8, w * 1.4, 0, w * 0.2); return;
    case 'drone': box(0x2a2c2a, w * 0.3, h * 0.3); box(0x3a3c3a, w, 10, 0, 0); box(0x3a3c3a, 10, h, 0, 0); g.fillStyle(0x1a1a1a, 0.5).fillCircle(X, Y, w * 0.7); return;
    case 'debris': box(0x3a3c3a); return;
    case 'bones': box(0xd8d0c0); box(0xd8d0c0, w * 0.3, h * 2, w * 0.2, 0); return;
    case 'mailbox': box(0x000000, w + 6, h + 6, 4, 6, 0.3); box(0x6a6e72); box(0xb02a22, 4, h, w / 2, 0); return;
    case 'bag': box(0x000000, w + 6, h + 6, 4, 6, 0.3); box(0x5a5a40); box(0x3e3e2c, w, h * 0.3, 0, -h * 0.25); return;
    case 'foxhole': g.fillStyle(0x2a2018, 1).fillEllipse(X, Y, w, h); g.fillStyle(0x1a140e, 1).fillEllipse(X, Y, w * 0.7, h * 0.6); return;
    case 'sign': box(0x000000, w + 6, h + 6, 4, 6, 0.3); box(0x2e5a3a); box(0xd8d4c8, w * 0.9, 3, 0, 0); return;
    case 'burnmark': g.fillStyle(0x14120e, 0.45).fillEllipse(X, Y, w, h * 0.8); return;
    case 'pole': g.fillStyle(0x000000, 0.3).fillCircle(X + 10, Y + 12, 12); g.fillStyle(0x5a4632, 1).fillCircle(X, Y, 13); g.fillStyle(0x3a2c1e, 1).fillCircle(X, Y, 6); box(0x4a3a28, 140, 10); g.lineStyle(1.5, 0x222222, 0.5).lineBetween(X - 70, Y - 2000, X - 70, Y + 2000); return;
    case 'pivot': { const c = Math.cos(a), s2 = Math.sin(a); g.lineStyle(10, 0x8a8a86, 1).lineBetween(X, Y, X + c * w, Y + s2 * w); g.lineStyle(3, 0x5a5a58, 1).lineBetween(X, Y + 8, X + c * w, Y + s2 * w + 8);
      for (let i = 0; i < w; i += 12 * PPM) g.fillStyle(0x2a2a2a, 1).fillCircle(X + c * i, Y + s2 * i, 26); return; }
  }
  if (o.k.startsWith('fence_')) {
    const x2 = (o.x2 ?? o.x) * PPM, y2 = (o.y2 ?? o.y) * PPM, L = Math.hypot(x2 - X, y2 - Y), n = Math.max(1, Math.floor(L / 230));
    if (o.k === 'fence_chain') { g.lineStyle(3, 0x8a8a86, 0.8).lineBetween(X, Y, x2, y2); for (let i = 0; i <= n; i++) g.fillStyle(0x6a6a66, 1).fillCircle(X + (x2 - X) * i / n, Y + (y2 - Y) * i / n, 5); }
    else if (o.k === 'fence_picket') { g.lineStyle(8, 0xd8d2c4, 0.9).lineBetween(X, Y, x2, y2); g.lineStyle(2, 0x8a8478, 1).lineBetween(X, Y + 4, x2, y2 + 4); }
    else { g.lineStyle(2, 0x6a6a66, 0.7).lineBetween(X, Y, x2, y2); for (let i = 0; i <= n; i++) g.fillStyle(0x6a5440, 1).fillCircle(X + (x2 - X) * i / n, Y + (y2 - Y) * i / n, 6); }
  }
}
