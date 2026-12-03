// Animals give mood and information, never loot: crows and geese lift off when someone gets close or shoots (a cue
// everyone can hear), deer bolt into the brush, stray dogs bark at strangers and may tag along, but never attack.
import Phaser from 'phaser';

const PPM = 96;
export type Species = 'crow' | 'goose' | 'deer' | 'dog' | 'rabbit';
interface Animal { sp: Species; x: number; y: number; hx: number; hy: number; vx: number; vy: number; a: number; state: 'idle' | 'flee' | 'gone' | 'follow' | 'wander'; t: number; bark: number }
export interface WildEvent { kind: 'flush' | 'bark' | 'bolt'; x: number; y: number; sp: Species }

export class Wildlife {
  animals: Animal[] = []; private g: Phaser.GameObjects.Graphics; private rnd: () => number;
  private hawk = { a: 0, r: 34 }; private flock: { x: number; y: number; vx: number; vy: number; t: number } | null = null;
  constructor(scene: Phaser.Scene, W: number, H: number, walkable: (x: number, y: number) => boolean, rnd: () => number, spots: { river: [number, number][]; open: [number, number][]; brush: [number, number][]; town: [number, number][]; rabbits: [number, number][] }) {
    this.rnd = rnd; this.g = scene.add.graphics().setDepth(11);
    const add = (sp: Species, x: number, y: number) => { if (x > 0 && y > 0 && x < W && y < H && walkable(x, y)) this.animals.push({ sp, x, y, hx: x, hy: y, vx: 0, vy: 0, a: rnd() * 6.28, state: sp === 'dog' ? 'wander' : 'idle', t: rnd() * 5, bark: 0 }); };
    for (const [x, y] of spots.open) for (let i = 0; i < 3 + Math.floor(rnd() * 5); i++) add('crow', x + (rnd() - 0.5) * 6, y + (rnd() - 0.5) * 6);
    for (const [x, y] of spots.river) for (let i = 0; i < 4 + Math.floor(rnd() * 6); i++) add('goose', x + (rnd() - 0.5) * 8, y + (rnd() - 0.5) * 8);
    for (const [x, y] of spots.brush) add('deer', x, y);
    for (const [x, y] of spots.town) add('dog', x, y);
    for (const [x, y] of spots.rabbits) add('rabbit', x, y);
  }
  /** Step every animal; `threats` are people (x, y, speed) and recent gunshots (x, y, Infinity). Returns things worth hearing. */
  update(dt: number, threats: [number, number, number][], px: number, py: number): WildEvent[] {
    const ev: WildEvent[] = [], flock = new Set<string>();
    for (const an of this.animals) {
      if (an.state === 'gone') continue;
      if (Math.abs(an.x - px) > 160 || Math.abs(an.y - py) > 160) continue;             // nothing happens out of earshot
      let near = Infinity, nx = 0, ny = 0, shot = false;
      for (const [tx, ty, sp] of threats) {
        const d = Math.hypot(tx - an.x, ty - an.y), scare = sp === Infinity ? 45 : an.sp === 'deer' ? (sp > 2.5 ? 40 : 24) : an.sp === 'dog' ? 22 : sp > 2.5 ? 16 : 9;
        if (d < scare && d < near) { near = d; nx = tx; ny = ty; shot = sp === Infinity; }
      }
      an.t -= dt;
      if (an.sp === 'crow' || an.sp === 'goose') {
        if (an.state === 'idle' && near < Infinity) {
          an.state = 'flee'; const a = Math.atan2(an.y - ny, an.x - nx) + (this.rnd() - 0.5) * 0.8, s = an.sp === 'goose' ? 9 : 11;
          an.vx = Math.cos(a) * s; an.vy = Math.sin(a) * s; an.t = 6;
          const key = `${Math.round(an.hx / 12)}_${Math.round(an.hy / 12)}`; if (!flock.has(key)) { flock.add(key); ev.push({ kind: 'flush', x: an.x, y: an.y, sp: an.sp }); }
        } else if (an.state === 'idle' && an.t <= 0) { an.t = 1 + this.rnd() * 3; an.a += (this.rnd() - 0.5) * 2; an.x += Math.cos(an.a) * 0.15; an.y += Math.sin(an.a) * 0.15; }
        if (an.state === 'flee') { an.x += an.vx * dt; an.y += an.vy * dt; an.a = Math.atan2(an.vy, an.vx); if (an.t <= 0) an.state = 'gone'; }
      } else if (an.sp === 'deer' || an.sp === 'rabbit') {
        const fast = an.sp === 'rabbit' ? 7 : 9;
        if (an.state === 'idle' && near < (an.sp === 'rabbit' ? 10 : Infinity)) { an.state = 'flee'; const a = Math.atan2(an.y - ny, an.x - nx) + (an.sp === 'rabbit' ? (this.rnd() - 0.5) * 1.2 : 0); an.vx = Math.cos(a) * fast; an.vy = Math.sin(a) * fast; an.t = an.sp === 'rabbit' ? 1.6 : 5; if (an.sp === 'deer') ev.push({ kind: 'bolt', x: an.x, y: an.y, sp: 'deer' }); }
        else if (an.state === 'idle' && an.t <= 0) { an.t = 2 + this.rnd() * 4; an.a += (this.rnd() - 0.5) * 1.5; an.x += Math.cos(an.a) * 0.6; an.y += Math.sin(an.a) * 0.6; }
        if (an.state === 'flee') { an.x += an.vx * dt; an.y += an.vy * dt; an.a = Math.atan2(an.vy, an.vx); if (an.t <= 0) an.state = an.sp === 'rabbit' ? 'idle' : 'gone'; }
      } else {
        // dogs: wander near home; bark at strangers; sometimes follow you at a distance; a shot sends them off
        if (shot) { an.state = 'flee'; const a = Math.atan2(an.y - ny, an.x - nx); an.vx = Math.cos(a) * 7; an.vy = Math.sin(a) * 7; an.t = 4; }
        if (an.state === 'flee') { an.x += an.vx * dt; an.y += an.vy * dt; an.a = Math.atan2(an.vy, an.vx); if (an.t <= 0) { an.state = 'wander'; an.hx = an.x; an.hy = an.y; } continue; }
        an.bark -= dt;
        if (near < 22 && an.bark <= 0) { an.bark = 1.2 + this.rnd() * 2.5; ev.push({ kind: 'bark', x: an.x, y: an.y, sp: 'dog' }); if (an.state === 'wander' && this.rnd() < 0.35) an.state = 'follow'; an.a = Math.atan2(ny - an.y, nx - an.x); }
        let tx = an.hx, ty = an.hy;
        if (an.state === 'follow') { const d = Math.hypot(px - an.x, py - an.y); if (d > 60) an.state = 'wander'; tx = px; ty = py; if (d < 5) { tx = an.x; ty = an.y; } }
        else if (an.t <= 0) { an.t = 3 + this.rnd() * 5; an.hx += (this.rnd() - 0.5) * 10; an.hy += (this.rnd() - 0.5) * 10; }
        const dx = tx - an.x, dy = ty - an.y, d = Math.hypot(dx, dy), sp = an.state === 'follow' ? 3.2 : 1;
        if (d > 0.5) { an.x += dx / d * Math.min(d, sp * dt); an.y += dy / d * Math.min(d, sp * dt); an.a = Math.atan2(dy, dx); }
      }
    }
    return ev;
  }
  /** Draw the ones you can see (visible = inside your view). */
  draw(visible: (x: number, y: number) => boolean, t: number, px = 0, py = 0, dt = 0.016) {
    const g = this.g; g.clear();
    // a hawk circling high overhead (only its shadow), and now and then a flock's shadow sweeping across the ground
    this.hawk.a += dt * 0.12; const hx = (px + Math.cos(this.hawk.a) * this.hawk.r) * PPM, hy = (py + Math.sin(this.hawk.a) * this.hawk.r * 0.7) * PPM;
    g.fillStyle(0x000000, 0.12).fillEllipse(hx, hy, 0.5 * PPM, 0.22 * PPM).fillEllipse(hx, hy, 0.18 * PPM, 1.2 * PPM);
    if (!this.flock && this.rnd() < dt * 0.02) { const a = this.rnd() * 6.28; this.flock = { x: px - Math.cos(a) * 40, y: py - Math.sin(a) * 40, vx: Math.cos(a) * 9, vy: Math.sin(a) * 9, t: 9 }; }
    if (this.flock) {
      const f = this.flock; f.x += f.vx * dt; f.y += f.vy * dt; f.t -= dt; if (f.t <= 0) this.flock = null;
      else for (let i = 0; i < 14; i++) g.fillStyle(0x000000, 0.1).fillEllipse((f.x + Math.sin(i * 2.1) * 4 + (i % 4)) * PPM, (f.y + Math.cos(i * 1.7) * 3) * PPM, 0.3 * PPM, 0.12 * PPM);
    }
    for (const an of this.animals) {
      if (an.state === 'gone' || !visible(an.x, an.y)) continue;
      const X = an.x * PPM, Y = an.y * PPM, c = Math.cos(an.a), s = Math.sin(an.a);
      const body = (len: number, wid: number, col: number, off = 0) => g.fillStyle(col, 1).fillEllipse(X + c * off * PPM, Y + s * off * PPM, len * PPM, wid * PPM);
      if (an.sp === 'crow' || an.sp === 'goose') {
        const fly = an.state === 'flee', big = an.sp === 'goose' ? 1.8 : 1, col = an.sp === 'goose' ? 0x6a5e50 : 0x16161a;
        if (fly) { const flap = Math.sin(t * 22 + an.hx) * 0.5 + 0.5, span = (0.35 + flap * 0.25) * big; g.lineStyle(5 * big, col, 1).lineBetween(X - s * span * PPM, Y + c * span * PPM, X + s * span * PPM, Y - c * span * PPM); }
        g.fillStyle(0x000000, 0.25).fillEllipse(X + 6, Y + 8, 0.3 * big * PPM, 0.14 * big * PPM);
        g.save(); g.fillStyle(col, 1).fillEllipse(X, Y, 0.28 * big * PPM, 0.13 * big * PPM); g.fillStyle(an.sp === 'goose' ? 0x1a1a1a : 0x2a2a30, 1).fillCircle(X + c * 0.14 * big * PPM, Y + s * 0.14 * big * PPM, 0.05 * big * PPM); g.restore();
      } else if (an.sp === 'rabbit') {
        g.fillStyle(0x000000, 0.2).fillEllipse(X + 4, Y + 5, 0.32 * PPM, 0.18 * PPM);
        g.fillStyle(0x8a7a62, 1).fillEllipse(X, Y, 0.3 * PPM, 0.17 * PPM); g.fillStyle(0xd8d0c0, 1).fillCircle(X - c * 0.15 * PPM, Y - s * 0.15 * PPM, 0.04 * PPM);
        g.fillStyle(0x7a6a52, 1).fillEllipse(X + c * 0.16 * PPM, Y + s * 0.16 * PPM, 0.1 * PPM, 0.08 * PPM);
      } else if (an.sp === 'deer') {
        g.fillStyle(0x000000, 0.25).fillEllipse(X + 10, Y + 12, 1.4 * PPM, 0.5 * PPM);
        g.lineStyle(0.5 * PPM, 0x8a6a46, 1).lineBetween(X - c * 0.55 * PPM, Y - s * 0.55 * PPM, X + c * 0.55 * PPM, Y + s * 0.55 * PPM);
        g.fillStyle(0x7a5c3c, 1).fillCircle(X + c * 0.75 * PPM, Y + s * 0.75 * PPM, 0.13 * PPM); g.fillStyle(0xd8cfc0, 1).fillCircle(X - c * 0.62 * PPM, Y - s * 0.62 * PPM, 0.08 * PPM);
      } else {
        g.fillStyle(0x000000, 0.25).fillEllipse(X + 8, Y + 10, 0.9 * PPM, 0.35 * PPM);
        g.lineStyle(0.3 * PPM, 0x5a4a3a, 1).lineBetween(X - c * 0.35 * PPM, Y - s * 0.35 * PPM, X + c * 0.35 * PPM, Y + s * 0.35 * PPM);
        g.fillStyle(0x4a3a2c, 1).fillCircle(X + c * 0.45 * PPM, Y + s * 0.45 * PPM, 0.1 * PPM);
        body(0.02, 0.02, 0x4a3a2c);
      }
    }
  }
  destroy() { this.g.destroy(); }
}
