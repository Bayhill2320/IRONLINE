// Animals give mood and information: crows and geese lift off when someone gets close or shoots (a cue everyone can
// hear), deer bolt into the brush, rabbits zig-zag away. Stray dogs bark at strangers, tag along for a while, then lose
// interest; they go quiet if you crouch or keep still, and they can't be hurt. Deer, rabbits, crows and geese can be
// hunted: a carcass gives meat and a hide to sell (0.6.5). Sprites come from tools/wanimals.py.
import Phaser from 'phaser';
import type { Target } from '../sim/ballistics';

const PPM = 96;
export type Species = 'crow' | 'goose' | 'deer' | 'dog' | 'rabbit';
type State = 'idle' | 'flee' | 'gone' | 'wander' | 'watch' | 'bored' | 'dead';
interface Animal {
  i: number; sp: Species; x: number; y: number; hx: number; hy: number; vx: number; vy: number; a: number; state: State; t: number;
  bark: number; hp: number; buck?: boolean; coat?: string; stride: number; graze: number; alert: number; interest: number; foeBark: number;
  img?: Phaser.GameObjects.Image; walking: number;
}
export interface WildEvent { kind: 'flush' | 'bark' | 'bolt' | 'kill'; x: number; y: number; sp: Species; buck?: boolean }

/** Every sprite frame the generator makes (public/assets/willamette/animals/<name>.png). */
export const ANIMAL_FRAMES: string[] = [
  ...['deer', 'buck'].flatMap((k) => ['idle', 'graze', 'walkA', 'walkB', 'run', 'dead'].map((f) => `${k}_${f}`)),
  ...['idle', 'walkA', 'walkB', 'run', 'dead'].map((f) => `rabbit_${f}`),
  ...['crow', 'goose'].flatMap((k) => ['idle', 'walkA', 'walkB', 'flyA', 'flyB', 'dead'].map((f) => `${k}_${f}`)),
  ...['tan', 'black', 'brindle'].flatMap((c) => ['idle', 'walkA', 'walkB', 'run', 'sit'].map((f) => `dog_${c}_${f}`)),
];
export function preloadAnimals(scene: Phaser.Scene, base: string) { for (const f of ANIMAL_FRAMES) scene.load.image(`an_${f}`, `${base}willamette/animals/${f}.png`); }

const HP: Record<Species, number> = { deer: 110, rabbit: 12, crow: 6, goose: 22, dog: Infinity };
/** What a carcass gives (item ids in data/items.ts). */
export const CARCASS: Record<Exclude<Species, 'dog'>, { name: string; items: [string, number][] }> = {
  deer: { name: 'Deer carcass', items: [['g_venison', 3], ['g_deerhide', 1]] },
  rabbit: { name: 'Rabbit', items: [['g_rabbit', 1], ['g_rabbitpelt', 1]] },
  goose: { name: 'Goose', items: [['g_goose', 1], ['g_feathers', 1]] },
  crow: { name: 'Crow', items: [['g_feathers', 1]] },
};

export class Wildlife {
  animals: Animal[] = []; private g: Phaser.GameObjects.Graphics; private rnd: () => number; private scene: Phaser.Scene;
  private hawk = { a: 0, r: 34 }; private flock: { x: number; y: number; vx: number; vy: number; t: number } | null = null;
  constructor(scene: Phaser.Scene, W: number, H: number, walkable: (x: number, y: number) => boolean, rnd: () => number, spots: { river: [number, number][]; open: [number, number][]; brush: [number, number][]; town: [number, number][]; rabbits: [number, number][] }) {
    this.rnd = rnd; this.scene = scene; this.g = scene.add.graphics().setDepth(11);
    const coats = ['tan', 'black', 'brindle'];
    const add = (sp: Species, x: number, y: number) => {
      if (!(x > 0 && y > 0 && x < W && y < H && walkable(x, y))) return;
      this.animals.push({ i: this.animals.length, sp, x, y, hx: x, hy: y, vx: 0, vy: 0, a: rnd() * 6.28, state: sp === 'dog' ? 'wander' : 'idle', t: rnd() * 5, bark: 0, hp: HP[sp],
        buck: sp === 'deer' && rnd() < 0.3, coat: sp === 'dog' ? coats[Math.floor(rnd() * 3)] : undefined, stride: 0, graze: rnd() * 6, alert: 0, interest: 0, foeBark: 0, walking: 0 });
    };
    for (const [x, y] of spots.open) for (let i = 0; i < 3 + Math.floor(rnd() * 5); i++) add('crow', x + (rnd() - 0.5) * 6, y + (rnd() - 0.5) * 6);
    for (const [x, y] of spots.river) for (let i = 0; i < 4 + Math.floor(rnd() * 6); i++) add('goose', x + (rnd() - 0.5) * 8, y + (rnd() - 0.5) * 8);
    for (const [x, y] of spots.brush) { add('deer', x, y); if (rnd() < 0.5) add('deer', x + 2 + rnd() * 3, y + (rnd() - 0.5) * 4); }
    for (const [x, y] of spots.town) add('dog', x, y);
    for (const [x, y] of spots.rabbits) add('rabbit', x, y);
  }

  /** Hit circles for shots (dogs are left out: they can't be hurt). Deer get three along the body. */
  targets(px: number, py: number, range = 130): Target[] {
    const out: Target[] = [];
    for (const an of this.animals) {
      if (an.sp === 'dog' || an.state === 'gone' || an.state === 'dead' || Math.abs(an.x - px) > range || Math.abs(an.y - py) > range) continue;
      if (an.sp === 'deer') { const c = Math.cos(an.a), s = Math.sin(an.a); for (const k of [-0.5, 0, 0.5]) out.push({ id: `an:${an.i}`, x: an.x + c * k, y: an.y + s * k, r: 0.24 }); }
      else out.push({ id: `an:${an.i}`, x: an.x, y: an.y, r: an.sp === 'goose' ? 0.2 : an.sp === 'rabbit' ? 0.13 : 0.11 });
    }
    return out;
  }
  /** A round hit animal `id`; returns a 'kill' event when it dies. */
  hurt(id: string, dmg: number, a: number): WildEvent | null {
    const an = this.animals[+id.split(':')[1]]; if (!an || an.state === 'dead' || an.sp === 'dog') return null;
    an.hp -= dmg;
    if (an.hp > 0) { an.state = 'flee'; an.vx = Math.cos(a) * 8; an.vy = Math.sin(a) * 8; an.t = an.sp === 'deer' ? 6 : 2; return null; }   // wounded: runs with the shot
    an.state = 'dead'; an.vx = an.vy = 0;
    return { kind: 'kill', x: an.x, y: an.y, sp: an.sp, buck: an.buck };
  }

  /**
   * Step every animal. `threats` are people (x, y, speed) and recent gunshots (x, y, Infinity); the first threat is you.
   * `quiet`: you're crouched, prone or keeping still, so dogs stop barking at you. Returns things worth hearing.
   */
  update(dt: number, threats: [number, number, number][], px: number, py: number, quiet = false): WildEvent[] {
    const ev: WildEvent[] = [], flock = new Set<string>();
    for (const an of this.animals) {
      if (an.state === 'gone' || an.state === 'dead') continue;
      if (Math.abs(an.x - px) > 160 || Math.abs(an.y - py) > 160) continue;             // nothing happens out of earshot
      let near = Infinity, nx = 0, ny = 0, shot = false, who = -1;
      for (const [k, [tx, ty, sp]] of threats.entries()) {
        const d = Math.hypot(tx - an.x, ty - an.y), scare = sp === Infinity ? 45 : an.sp === 'deer' ? (sp > 2.5 ? 40 : sp > 0.3 ? 24 : 9) : an.sp === 'dog' ? 22 : sp > 2.5 ? 16 : 9;
        if (d < scare && d < near) { near = d; nx = tx; ny = ty; shot = sp === Infinity; who = k; }
      }
      an.t -= dt; an.walking = 0;
      if (an.sp === 'crow' || an.sp === 'goose') {
        if (an.state === 'idle' && near < Infinity) {
          an.state = 'flee'; const a = Math.atan2(an.y - ny, an.x - nx) + (this.rnd() - 0.5) * 0.8, s = an.sp === 'goose' ? 9 : 11;
          an.vx = Math.cos(a) * s; an.vy = Math.sin(a) * s; an.t = 6;
          const key = `${Math.round(an.hx / 12)}_${Math.round(an.hy / 12)}`; if (!flock.has(key)) { flock.add(key); ev.push({ kind: 'flush', x: an.x, y: an.y, sp: an.sp }); }
        } else if (an.state === 'idle' && an.t <= 0) { an.t = 1 + this.rnd() * 3; an.a += (this.rnd() - 0.5) * 2; an.x += Math.cos(an.a) * 0.15; an.y += Math.sin(an.a) * 0.15; an.stride += 0.15; }
        if (an.state === 'flee') { an.x += an.vx * dt; an.y += an.vy * dt; an.a = Math.atan2(an.vy, an.vx); if (an.t <= 0) an.state = 'gone'; }
      } else if (an.sp === 'deer' || an.sp === 'rabbit') {
        const fast = an.sp === 'rabbit' ? 7 : 9;
        // deer lift their heads and stare for a moment before they bolt (unless it's a shot)
        if (an.state === 'idle' && an.sp === 'deer' && near < Infinity && !shot && an.alert < 1.2) { an.alert += dt; an.a = an.a + Math.sign(Math.sin(Math.atan2(ny - an.y, nx - an.x) - an.a)) * Math.min(1.5 * dt, 0.05); }
        else if (an.state === 'idle' && near < (an.sp === 'rabbit' ? 10 : Infinity)) {
          an.state = 'flee'; const a = Math.atan2(an.y - ny, an.x - nx) + (an.sp === 'rabbit' ? (this.rnd() - 0.5) * 1.2 : 0);
          an.vx = Math.cos(a) * fast; an.vy = Math.sin(a) * fast; an.t = an.sp === 'rabbit' ? 1.6 : 5; if (an.sp === 'deer') ev.push({ kind: 'bolt', x: an.x, y: an.y, sp: 'deer' });
        } else if (an.state === 'idle') {
          if (near === Infinity) an.alert = Math.max(0, an.alert - dt * 0.3);
          an.graze -= dt;
          if (an.t <= 0) { an.t = 2 + this.rnd() * 4; an.a += (this.rnd() - 0.5) * 1.5; }
          if (an.sp === 'deer' && an.graze < 0 && an.graze > -1.6 && an.alert === 0) { an.x += Math.cos(an.a) * 0.6 * dt; an.y += Math.sin(an.a) * 0.6 * dt; an.stride += 0.6 * dt; an.walking = 1; }   // a few slow steps
          if (an.sp === 'rabbit' && an.t < 0.3) { an.x += Math.cos(an.a) * 1.2 * dt; an.y += Math.sin(an.a) * 1.2 * dt; an.stride += 1.2 * dt; an.walking = 1; }                   // a hop
          if (an.graze < -1.6) an.graze = 4 + this.rnd() * 8;
        }
        if (an.state === 'flee') {
          an.x += an.vx * dt; an.y += an.vy * dt; an.a = Math.atan2(an.vy, an.vx); an.stride += fast * dt; an.walking = 2;
          if (an.t <= 0) { an.state = an.sp === 'rabbit' ? 'idle' : 'gone'; an.alert = 0; }
        }
      } else this.dog(an, dt, threats, px, py, quiet, near, shot, who, nx, ny, ev);
    }
    return ev;
  }

  /** Dogs: wander near home; bark when they first see you and trail you for a while (30–60 s), then lose interest. */
  private dog(an: Animal, dt: number, threats: [number, number, number][], px: number, py: number, quiet: boolean, near: number, shot: boolean, who: number, nx: number, ny: number, ev: WildEvent[]) {
    if (shot && near < 45) { an.state = 'flee'; const a = Math.atan2(an.y - ny, an.x - nx); an.vx = Math.cos(a) * 7; an.vy = Math.sin(a) * 7; an.t = 4; an.interest = 0; }
    if (an.state === 'flee') {
      an.x += an.vx * dt; an.y += an.vy * dt; an.a = Math.atan2(an.vy, an.vx); an.stride += 7 * dt; an.walking = 2;
      if (an.t <= 0) { an.state = 'bored'; an.t = 60 + this.rnd() * 60; } return;
    }
    an.bark -= dt; an.foeBark -= dt;
    const dp = Math.hypot(px - an.x, py - an.y), seesYou = dp < 22 && threats[0];
    if (an.state === 'bored' && an.t <= 0) an.state = 'wander';
    if (an.state === 'wander' && seesYou) {                                             // first sight: a burst of barking
      an.state = 'watch'; an.interest = 30 + this.rnd() * 30; an.bark = 0;
    }
    if (an.state === 'watch') {
      an.interest -= dt * (quiet ? 2 : 1);
      if (an.interest <= 0 || dp > 60) { an.state = 'bored'; an.t = 90 + this.rnd() * 60; an.hx += (this.rnd() - 0.5) * 6; }
      an.a = rotTo(an.a, Math.atan2(py - an.y, px - an.x), 4 * dt);
      if (!quiet && an.bark <= 0 && dp < 26) { an.bark = 1.4 + this.rnd() * 2.6; ev.push({ kind: 'bark', x: an.x, y: an.y, sp: 'dog' }); }
    } else if (who > 0 && near < 18 && an.foeBark <= 0) {                               // a soldier walking past gets a few barks too
      an.foeBark = 20 + this.rnd() * 20; ev.push({ kind: 'bark', x: an.x, y: an.y, sp: 'dog' }); an.a = Math.atan2(ny - an.y, nx - an.x);
    }
    let tx = an.hx, ty = an.hy, speed = 1;
    if (an.state === 'watch') {
      // trail you at 5–8 m; if you keep still or crouch it sits down and watches
      if (quiet) { tx = an.x; ty = an.y; } else if (dp > 7) { tx = px; ty = py; speed = dp > 14 ? 4 : 2.2; } else { tx = an.x; ty = an.y; }
    } else if (an.t <= 0) { an.t = 3 + this.rnd() * 5; an.hx += (this.rnd() - 0.5) * 10; an.hy += (this.rnd() - 0.5) * 10; }
    const dx = tx - an.x, dy = ty - an.y, d = Math.hypot(dx, dy);
    if (d > 0.5) { const st = Math.min(d, speed * dt); an.x += dx / d * st; an.y += dy / d * st; an.stride += st; an.walking = speed > 3 ? 2 : 1; if (an.state !== 'watch') an.a = rotTo(an.a, Math.atan2(dy, dx), 5 * dt); }
  }

  private frame(an: Animal, t: number): string {
    const step = (len: number) => (Math.floor(an.stride / len) % 2 ? 'walkB' : 'walkA');
    if (an.sp === 'crow' || an.sp === 'goose') {
      if (an.state === 'dead') return `${an.sp}_dead`;
      if (an.state === 'flee') return `${an.sp}_${Math.floor(t * (an.sp === 'goose' ? 5 : 8) + an.i) % 2 ? 'flyA' : 'flyB'}`;
      return `${an.sp}_${an.t > 0.6 || an.stride === 0 ? 'idle' : step(0.08)}`;
    }
    if (an.sp === 'deer') {
      const k = an.buck ? 'buck' : 'deer';
      if (an.state === 'dead') return `${k}_dead`;
      if (an.walking === 2) return `${k}_${Math.floor(an.stride / 1.1) % 2 ? 'run' : 'walkB'}`;
      if (an.walking === 1) return `${k}_${step(0.45)}`;
      return `${k}_${an.alert > 0 || an.graze < 2 ? 'idle' : 'graze'}`;
    }
    if (an.sp === 'rabbit') return an.state === 'dead' ? 'rabbit_dead' : an.walking === 2 ? `rabbit_${Math.floor(an.stride / 0.6) % 2 ? 'run' : 'walkA'}` : an.walking ? `rabbit_${step(0.2)}` : 'rabbit_idle';
    const c = `dog_${an.coat}`;
    if (an.walking === 2) return `${c}_${Math.floor(an.stride / 0.8) % 2 ? 'run' : 'walkB'}`;
    if (an.walking === 1) return `${c}_${step(0.35)}`;
    return `${c}_${an.state === 'watch' ? 'sit' : 'idle'}`;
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
      const show = an.state !== 'gone' && Math.abs(an.x - px) < 40 && Math.abs(an.y - py) < 40 && visible(an.x, an.y);
      if (!show) { an.img?.setVisible(false); continue; }
      const key = `an_${this.frame(an, t)}`;
      if (!an.img) an.img = this.scene.add.image(0, 0, key).setDepth(an.state === 'flee' && (an.sp === 'crow' || an.sp === 'goose') ? 30 : 11);
      if (an.img.texture.key !== key) an.img.setTexture(key);
      // flying birds sit above the trees, and their sprite rides up off the ground a little
      const fly = an.state === 'flee' && (an.sp === 'crow' || an.sp === 'goose');
      an.img.setVisible(true).setPosition(an.x * PPM, an.y * PPM - (fly ? 30 : 0)).setRotation(an.a).setDepth(fly ? 30 : an.state === 'dead' ? 10 : 11);
    }
  }
  destroy() { this.g.destroy(); for (const an of this.animals) an.img?.destroy(); }
}

const rotTo = (a: number, b: number, max: number) => { const d = Math.atan2(Math.sin(b - a), Math.cos(b - a)); return a + Math.max(-max, Math.min(max, d)); };
