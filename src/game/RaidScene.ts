// 0.2 raid: Marlow, Main Street around Ray's Diner, true scale (96 px = 1 m).
// Game rules live in src/sim (pure, tested); this scene handles input, drawing, sound and feel.
import Phaser from 'phaser';
import { Hud, Zone, ZoneState } from '../ui/hud';
import { BloodVignette, Crosshair, Debug } from '../ui/overlays';
import { EXPLORE_TRACKS, playMusic, sfxClick, sfxDoor, sfxFlesh, sfxGlass, sfxGun, sfxHeartbeat, sfxImpact, sfxPlate, sfxReload, sfxStep, stopMusic } from '../audio';
import { settings } from '../settings';
import { EventBus } from '../core/events';
import { makeRng } from '../core/rng';
import { PRIMARIES, WEAPONS } from '../data/weapons';
import { Gun, SpreadCtx, Stance } from '../sim/weapon';
import { clearSight, Material, Solid, Target, traceShot } from '../sim/ballistics';
import { conditions, Conditions, Light, Weather, visibility, circleVisibility } from '../sim/vision';
import { Lighting } from './lighting';
import { inRect, pointInPoly, Pt, Rect, wrapAngle } from '../sim/geom';

const PPM = 96, D2R = Math.PI / 180;
const FWD = { stand: 40 * D2R, prone: 0 };          // the art faces 40° (standing) / 0° (prone)
const RAID_SECONDS = 25 * 60;
const EXTRACT: Rect = [30.6, 8.9, 32, 16];
const RACK = { x: 16, y: 19.4 };
const ZONE_HP: Record<Zone, number> = { head: 35, thorax: 85, stomach: 70, larm: 60, rarm: 60, lleg: 65, rleg: 65 };

interface Level {
  w: number; h: number; colliders: { r: Rect; m: Material; win?: number }[];
  windows: { id: number; r: Rect; broken: boolean }[];
  doors: { id: string; hinge: [number, number]; len: number; closed: number; open: number; start: string }[];
  surfaces: { r: Rect; s: string }[]; zones: { name: string | null; area: string; rect: Rect }[];
  targets: { x: number; y: number; kind: 'plate' | 'paper' }[];
  roof: { x: number; y: number; inside: Rect }; awning: { x: number; y: number; under: Rect };
  player: [number, number]; enemies: { x: number; y: number; facing: number }[];
}
export interface RaidResult { outcome: 'extracted' | 'kia' | 'mia' | 'quit'; place: string; time: number; shots: number; hits: number; kills: number; killedBy?: string; }
interface Door { id: string; hx: number; hy: number; len: number; closed: number; open: number; ang: number; target: number; }
interface Enemy { id: string; x: number; y: number; facing: number; alive: boolean; hp: number; seen: number; cool: number; s: Phaser.GameObjects.Image; vis: number; heard: number; }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; c: number; size: number; }

export class RaidScene extends Phaser.Scene {
  private L!: Level; private hud!: Hud; private xh!: Crosshair; private blood!: BloodVignette; private dbg!: Debug;
  private onEnd!: (r: RaidResult) => void; private bus = new EventBus(); private rand = makeRng(Date.now() & 0xffff);
  private light: Light = 'day'; private weather: Weather = 'overcast'; private cond!: Conditions; private lit!: Lighting;
  // world
  private moveSolids: Rect[] = []; private solids: Solid[] = []; private doors: Door[] = [];
  private windows: Level['windows'] = []; private plates: { x: number; y: number; hit: number }[] = []; private paper = { x: 0, y: 0 };
  // drawing
  private player!: Phaser.GameObjects.Image; private roof!: Phaser.GameObjects.Image; private awning!: Phaser.GameObjects.Image;
  private decals!: Phaser.GameObjects.Graphics; private doorG!: Phaser.GameObjects.Graphics; private fxg!: Phaser.GameObjects.Graphics; private dbgG!: Phaser.GameObjects.Graphics;
  private particles: Particle[] = []; private tracers: { x0: number; y0: number; x1: number; y1: number; t: number; c: number }[] = [];
  private flash = 0;
  // player state (metres, radians)
  private x = 0; private y = 0; private vx = 0; private vy = 0; private facing = 0; private aim = 0;
  private stance: Stance = 'stand'; private stanceT = 0; private lean = 0; private leanDir = 0; private ads = 0; private adsToggled = false;
  private stam = 1; private stepAcc = 0; private lastRun = -9; private torch = false; private kick = 0;
  private guns: Gun[] = []; private gi = 0; private swapT = 0; private trigger = false; private triggerWas = false;
  private hp: Record<Zone, number> = { ...ZONE_HP }; private bleeds: { zone: Zone; rate: number }[] = []; private hitFlash = 0; private beatT = 0;
  private enemies: Enemy[] = []; private elapsed = 0; private left = RAID_SECONDS; private heat = 1;
  private shots = 0; private hitsDone = 0; private kills = 0; private extractT = 0; private over = false; private combat = false; private paused = false;
  private poly: Pt[] = []; private circ: Pt[] = []; private hudDirty = true; private note = ''; private noteT = 0;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;

  constructor() { super('raid'); }

  init(data: { hudParent: HTMLElement; onEnd: (r: RaidResult) => void }) {
    this.onEnd = data.onEnd;
    this.blood = new BloodVignette(data.hudParent);       // under the HUD
    this.hud = new Hud(data.hudParent);
    this.xh = new Crosshair(data.hudParent);
    this.dbg = new Debug(data.hudParent);
    const h = location.hash, r = Math.random();
    this.light = h.includes('night') ? 'night' : h.includes('dusk') ? 'dusk' : h.includes('day') ? 'day' : r < 0.5 ? 'day' : r < 0.85 ? 'dusk' : 'night';
    const w = Math.random();
    this.weather = h.includes('rain') ? 'rain' : h.includes('fog') ? 'fog' : h.includes('clear') ? 'clear' : h.includes('overcast') ? 'overcast'
      : w < 0.45 ? 'overcast' : w < 0.65 ? 'clear' : w < 0.85 ? 'rain' : 'fog';
    this.cond = conditions(this.light, this.weather);
    Object.assign(this, { enemies: [], particles: [], tracers: [], bleeds: [], hp: { ...ZONE_HP }, elapsed: 0, left: RAID_SECONDS, heat: 1, shots: 0, hitsDone: 0, kills: 0,
      extractT: 0, over: false, combat: false, paused: false, stance: 'stand', lean: 0, ads: 0, adsToggled: false, stam: 1, vx: 0, vy: 0, torch: this.light === 'night', gi: 0, swapT: 0, hitFlash: 0, leanDir: 0 });
    this.guns = [new Gun(WEAPONS.hx4), new Gun(WEAPONS.p19)];
  }

  preload() {
    const B = import.meta.env.BASE_URL + 'assets/';
    this.load.json('marlow', B + 'marlow.json');
    ['marlow_ground', 'diner_roof', 'diner_awning', 'coalition'].forEach((k) => this.load.image(k, `${B}img/${k}.png`));
    for (const g of Object.keys(WEAPONS)) { this.load.image(`op_${g}`, `${B}img/op_${g}.png`); this.load.image(`op_${g}_prone`, `${B}img/op_${g}_prone.png`); }
  }

  create() {
    this.L = this.cache.json.get('marlow');
    const L = this.L;
    this.windows = L.windows.map((w) => ({ ...w }));
    this.doors = L.doors.map((d) => { const a = (d.start === 'open' ? d.open : d.closed) * D2R; return { id: d.id, hx: d.hinge[0], hy: d.hinge[1], len: d.len, closed: d.closed * D2R, open: d.open * D2R, ang: a, target: a }; });
    this.rebuildSolids();
    this.add.image(0, 0, 'marlow_ground').setOrigin(0);
    this.decals = this.add.graphics().setDepth(4);
    this.plates = L.targets.filter((t) => t.kind === 'plate').map((t) => ({ x: t.x, y: t.y, hit: 0 }));
    const pp = L.targets.find((t) => t.kind === 'paper'); if (pp) this.paper = { x: pp.x, y: pp.y };
    this.drawStatic();
    this.doorG = this.add.graphics().setDepth(9);
    L.enemies.forEach((e, i) => {
      const s = this.add.image(e.x * PPM, e.y * PPM, 'coalition').setDepth(10);
      this.enemies.push({ id: 'e' + i, x: e.x, y: e.y, facing: e.facing * D2R, alive: true, hp: 100, seen: 0, cool: 1.5, s, vis: 0, heard: 0 });
    });
    [this.x, this.y] = L.player;
    this.player = this.add.image(this.x * PPM, this.y * PPM, 'op_hx4').setDepth(11);
    this.fxg = this.add.graphics().setDepth(12);
    this.roof = this.add.image(L.roof.x * PPM, L.roof.y * PPM, 'diner_roof').setOrigin(0).setDepth(20).setAlpha(0);
    this.awning = this.add.image(L.awning.x * PPM, L.awning.y * PPM, 'diner_awning').setOrigin(0).setDepth(20);
    this.dbgG = this.add.graphics().setDepth(40);
    const cam = this.cameras.main; cam.setBounds(0, 0, L.w * PPM, L.h * PPM); cam.setBackgroundColor('#000');
    cam.setZoom(this.zoomFor()); this.lit = new Lighting(this, this.cond);
    this.scale.on('resize', this.fit, this); cam.centerOn(this.x * PPM, this.y * PPM);

    const kb = this.input.keyboard!;
    this.keys = kb.addKeys('W,A,S,D,SHIFT,C,Z,Q,E,R,H,X,T,F,L,ONE,TWO,ESC,BACKTICK') as Record<string, Phaser.Input.Keyboard.Key>;
    this.keys.H.on('down', () => this.hud.toggle());
    this.keys.X.on('down', () => { if (this.gun.cycleMode()) { sfxReload('mode'); this.hudDirty = true; } else this.say(`${this.gun.def.name}: ${this.gun.def.modes[0].toLowerCase()} only`); });
    this.keys.C.on('down', () => this.setStance(this.stance === 'crouch' ? 'stand' : 'crouch'));
    this.keys.Z.on('down', () => this.setStance(this.stance === 'prone' ? 'crouch' : 'prone'));
    this.keys.R.on('down', () => { if (this.swapT <= 0 && this.gun.reload()) { sfxReload(this.gun.def.perShell ? 'shell' : 'mag'); this.hudDirty = true; } });
    this.keys.T.on('down', () => { this.say(`${this.gun.def.name}: ${this.gun.check()}`); this.hudDirty = true; });
    this.keys.F.on('down', () => this.interact());
    this.keys.L.on('down', () => { this.torch = !this.torch; sfxClick(); });
    const lean = (d: number) => { if (settings.leanToggle) this.leanDir = this.leanDir === d ? 0 : d; };
    this.keys.Q.on('down', () => lean(-1)); this.keys.E.on('down', () => lean(1));
    this.keys.ONE.on('down', () => this.swapTo(0)); this.keys.TWO.on('down', () => this.swapTo(1));
    this.keys.ESC.on('down', () => this.togglePause());
    this.keys.BACKTICK.on('down', () => this.dbg.toggle());
    this.input.mouse?.disableContextMenu();
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => { if (p.rightButtonDown() && settings.adsToggle) this.adsToggled = !this.adsToggled; });

    this.bus.on('shot', (e) => { if (e.by === 'player') this.enemiesHear(e.x, e.y, e.loud); });
    this.bus.on('step', (e) => { if (e.run) this.enemiesHear(e.x, e.y, 12 * this.cond.hearing); });

    this.hud.heat(this.heat); this.hud.stance('STAND');
    this.hud.location(null, `MARLOW · MAIN STREET · ${this.cond.label}`);
    this.refreshBody();
    if (settings.exploreMusic) playMusic(EXPLORE_TRACKS, { volume: 0.45, fade: 6000 }); else stopMusic(2000);
    (window as unknown as { __raid?: RaidScene }).__raid = this;   // handy for automated playtests
    this.events.once('shutdown', () => { [this.hud, this.xh, this.blood, this.dbg].forEach((u) => u.destroy()); this.bus.clear(); this.scale.off('resize', this.fit, this); this.lit.destroy(); });
  }

  // ------------------------------------------------------------------ setup helpers
  private get gun() { return this.guns[this.gi]; }
  /** 11.25 m of world vertically on any screen (falls back to the window size if the game hasn't been laid out yet). */
  private zoomFor() { return Math.max(200, this.scale.height || innerHeight) / 1080; }
  private fit() { this.cameras.main.setZoom(this.zoomFor()); this.lit?.resize(); }   // 11.25 m of world vertically on any screen
  private rebuildSolids() {
    this.solids = this.L.colliders.map((c) => {
      if (c.m === 'glass' && this.windows[c.win!]?.broken) return { r: c.r, m: 'low' as Material, id: c.win };
      return { r: c.r, m: c.m, id: c.win };
    });
    this.moveSolids = this.L.colliders.map((c) => c.r);
    for (const d of this.doors) {
      if (Math.abs(wrapAngle(d.ang - d.closed)) < 8 * D2R) {
        const ex = d.hx + Math.cos(d.closed) * d.len, ey = d.hy + Math.sin(d.closed) * d.len;
        const r: Rect = [Math.min(d.hx, ex) - 0.04, Math.min(d.hy, ey) - 0.04, Math.max(d.hx, ex) + 0.04, Math.max(d.hy, ey) + 0.04];
        this.solids.push({ r, m: 'door', id: d.id }); this.moveSolids.push(r);
      }
    }
  }
  private drawStatic() {
    const g = this.decals;
    for (const p of this.plates) { g.fillStyle(0x3a3a3a, 1).fillRect(p.x * PPM - 3, p.y * PPM, 6, 40); g.fillStyle(0x8a8c8e, 1).fillCircle(p.x * PPM, p.y * PPM, 0.22 * PPM); g.lineStyle(3, 0x2a2a2a).strokeCircle(p.x * PPM, p.y * PPM, 0.22 * PPM); }
    const pp = this.paper; g.fillStyle(0xd8d0b8, 1).fillRect(pp.x * PPM - 24, pp.y * PPM - 30, 48, 60); g.fillStyle(0x2a2a2a, 1).fillCircle(pp.x * PPM, pp.y * PPM - 14, 9).fillRect(pp.x * PPM - 14, pp.y * PPM - 4, 28, 30);
    g.fillStyle(0x4a3a2a, 1).fillRect(RACK.x * PPM - 60, RACK.y * PPM - 12, 120, 24); g.fillStyle(0x6a5a46, 1).fillRect(RACK.x * PPM - 60, RACK.y * PPM - 12, 120, 5);
    for (let i = 0; i < 4; i++) g.fillStyle(0x1d1e20, 1).fillRect(RACK.x * PPM - 50 + i * 30, RACK.y * PPM - 30, 4, 46);
  }

  // ------------------------------------------------------------------ actions
  private say(t: string) { this.note = t; this.noteT = 2.5; this.hudDirty = true; }
  private setStance(s: Stance) {
    if (s === this.stance) return;
    this.stanceT = s === 'prone' || this.stance === 'prone' ? 0.8 : 0.25;
    this.stance = s; this.hud.stance(s === 'stand' ? 'STAND' : s === 'crouch' ? 'CROUCH' : 'PRONE'); this.updateSprite();
  }
  private swapTo(i: number) {
    if (i === this.gi || this.swapT > 0) return;
    this.gi = i; this.swapT = i === 1 ? 0.45 : 0.7; sfxReload('mode'); this.updateSprite(); this.hudDirty = true;
  }
  private updateSprite() { this.player.setTexture(`op_${this.gun.def.id}${this.stance === 'prone' ? '_prone' : ''}`); }
  private interact() {
    let best: Door | null = null, bd = 1.4;
    for (const d of this.doors) { const mx = d.hx + Math.cos(d.closed) * d.len / 2, my = d.hy + Math.sin(d.closed) * d.len / 2, dd = Math.hypot(this.x - mx, this.y - my); if (dd < bd) { bd = dd; best = d; } }
    if (best) {
      const isOpen = Math.abs(wrapAngle(best.target - best.closed)) > 0.1;
      best.target = isOpen ? best.closed : best.open; sfxDoor(!isOpen); this.bus.emit('door', { id: best.id, open: !isOpen }); return;
    }
    if (Math.hypot(this.x - RACK.x, this.y - RACK.y) < 1.6) {
      const cur = PRIMARIES.indexOf(this.guns[0].def.id), next = PRIMARIES[(cur + 1) % PRIMARIES.length];
      this.guns[0] = new Gun(WEAPONS[next]); this.gi = 0; this.swapT = 0.8; sfxReload('mag'); this.updateSprite();
      this.say(`Took the ${WEAPONS[next].name} (${WEAPONS[next].caliber})`);
    }
  }
  private togglePause() {
    if (this.over) return;
    this.paused = !this.paused;
    const ui = document.getElementById('ui')!;
    if (this.paused) {
      const p = document.createElement('div'); p.className = 'pause screen'; p.id = 'pause'; p.style.background = 'rgba(5,6,7,.6)';
      p.innerHTML = '<nav><button type="button" data-a="resume">RESUME</button><button type="button" data-a="quit">LEAVE RAID</button></nav>';
      p.addEventListener('click', (e) => { const a = (e.target as HTMLElement).dataset.a; if (a === 'resume') this.togglePause(); if (a === 'quit') { this.togglePause(); this.end('quit'); } });
      ui.append(p); (p.querySelector('button') as HTMLButtonElement).focus();
    } else document.getElementById('pause')?.remove();
  }
  private spreadCtx(): SpreadCtx {
    return { ads: this.ads, speed: Math.hypot(this.vx, this.vy), running: this.elapsed - this.lastRun < 0.05, stance: this.stance, armHurt: this.hp.larm < 30 || this.hp.rarm < 30 };
  }
  /** Where your eyes and muzzle are, including the lean (never pushed through a wall). */
  private viewOrigin(): [number, number] {
    if (Math.abs(this.lean) < 0.01) return [this.x, this.y];
    const want = this.lean * 0.45, a = this.facing + (want > 0 ? Math.PI / 2 : -Math.PI / 2);
    const tr = traceShot(this.solids.filter((s) => s.m !== 'low' && s.m !== 'glass'), [], this.x, this.y, a, Math.abs(want), 0);
    const d = Math.max(0, Math.min(Math.abs(want), tr.end - 0.2));
    return [this.x + Math.cos(a) * d, this.y + Math.sin(a) * d];
  }

  private fire() {
    const g = this.gun, ctx = this.spreadCtx();
    if (this.swapT > 0 || this.stanceT > 0 || this.elapsed - this.lastRun < 0.3) return;
    const offs = g.fire(ctx, this.rand);
    if (offs === null) { sfxClick(); this.say('Empty · R to reload'); return; }
    if (!offs.length) return;
    this.shots++; this.hudDirty = true;
    const [vx0, vy0] = this.viewOrigin(), d = g.def;
    const mx = vx0 + Math.cos(this.facing) * 0.75, my = vy0 + Math.sin(this.facing) * 0.75;
    sfxGun({ power: d.damage > 60 ? 1.4 : d.damage > 40 ? 1.15 : d.pellets > 1 ? 1.3 : d.damage > 30 ? 1 : 0.7, suppressed: d.suppressed, shotgun: d.pellets > 1 });
    this.bus.emit('shot', { x: mx, y: my, loud: d.loud, by: 'player', gun: d.id });
    this.kick = d.kick; this.flash = d.suppressed ? 0.03 : 0.06;
    this.cameras.main.shake(70, d.shake * settings.shake * (1 - 0.4 * this.ads));
    if (this.shots % 15 === 0) { this.heat = Math.min(5, this.heat + 1); this.hud.heat(this.heat); }
    const targets: Target[] = [
      ...this.enemies.filter((e) => e.alive).map((e) => ({ id: e.id, x: e.x, y: e.y, r: 0.28 })),
      ...this.plates.map((p, i) => ({ id: 'plate' + i, x: p.x, y: p.y, r: 0.22 })),
      { id: 'paper', x: this.paper.x, y: this.paper.y - 0.1, r: 0.3 }];
    for (const off of offs) {
      const a = this.facing + off, tr = traceShot(this.solids, targets, mx, my, a, 120, d.pen);
      this.tracers.push({ x0: mx, y0: my, x1: mx + Math.cos(a) * tr.end, y1: my + Math.sin(a) * tr.end, t: 0.05, c: 0xffe6a0 });
      for (const ev of tr.events) this.impact(ev.x, ev.y, ev.m, ev.through, a, ev.id);
      if (tr.hit) this.hitTarget(tr.hit.target.id, tr.hit.energy * d.damage * g.falloff(tr.hit.t), tr.hit.t, mx + Math.cos(a) * tr.hit.t, my + Math.sin(a) * tr.hit.t, a, d.pen);
      else if (!tr.events.length || tr.events[tr.events.length - 1].through) this.impact(mx + Math.cos(a) * tr.end, my + Math.sin(a) * tr.end, 'ground', false, a);
    }
    this.decals.fillStyle(0xc4a048, 1).fillRect((this.x + Math.cos(this.facing + 1.7) * 0.45 + (this.rand() - 0.5) * 0.4) * PPM, (this.y + Math.sin(this.facing + 1.7) * 0.45 + (this.rand() - 0.5) * 0.4) * PPM, 6, 2);
    this.startCombat();
  }
  private hitTarget(id: string, dmg: number, dist: number, hx: number, hy: number, a: number, pen: number) {
    if (id.startsWith('plate')) { const p = this.plates[+id.slice(5)]; p.hit = 0.25; sfxPlate(dist); this.spark(hx, hy, a, 6); this.hitsDone++; return; }
    if (id === 'paper') { this.decals.fillStyle(0x111111, 1).fillCircle(hx * PPM, hy * PPM, 2.5); this.hitsDone++; return; }
    const e = this.enemies.find((x) => x.id === id); if (!e) return;
    this.hitsDone++;
    const r = this.rand(), zone = r < 0.07 ? 'head' : r < 0.5 ? 'thorax' : r < 0.62 ? 'stomach' : 'limb';
    let dealt = dmg * (zone === 'head' ? 3 : zone === 'limb' ? 0.65 : 1);
    if (zone === 'thorax' && this.rand() < 0.7 && pen < 0.8) dealt = 6;   // Coalition heavy armour plate
    e.hp -= dealt; e.seen = Math.max(e.seen, 1); e.heard = 1;
    sfxFlesh(); this.bleedFx(hx, hy, a, dealt > 10 ? 10 : 3);
    if (e.hp <= 0 && e.alive) {
      e.alive = false; this.kills++; this.heat = Math.min(5, this.heat + 1); this.hud.heat(this.heat);
      e.s.setTint(0x6a6a6a);
      this.decals.fillStyle(0x4a0f0c, 0.85).fillEllipse(e.x * PPM + 14, e.y * PPM + 8, 70, 46);
    }
  }
  private impact(x: number, y: number, m: string, through: boolean, a: number, id?: string | number) {
    this.bus.emit('impact', { x, y, m, through });
    const dist = Math.hypot(x - this.x, y - this.y);
    if (m === 'glass' && typeof id === 'number' && !this.windows[id].broken) return this.breakWindow(id);
    if (m === 'glass' || m === 'low') return;
    if (m === 'brick' || m === 'car') { this.spark(x, y, a, m === 'car' ? 5 : 2); this.dust(x, y, a, m === 'brick' ? 0xa08a78 : 0x555555, 8); }
    else if (m === 'wood' || m === 'door') this.dust(x, y, a, 0x8a6a4a, 7);
    else this.dust(x, y, a, 0x6a6458, 6);
    if (m !== 'ground') this.decals.fillStyle(0x151515, 0.9).fillCircle(x * PPM, y * PPM, 2.2);
    else this.decals.fillStyle(0x202020, 0.4).fillCircle(x * PPM, y * PPM, 3);
    if (!through) sfxImpact(m, dist);
  }
  private breakWindow(id: number) {
    const w = this.windows[id]; w.broken = true; this.rebuildSolids();
    const [x0, y0, x1, y1] = w.r; sfxGlass(Math.hypot((x0 + x1) / 2 - this.x, y0 - this.y));
    this.bus.emit('glass', { id, x: (x0 + x1) / 2, y: y0 });
    const g = this.decals; g.fillStyle(0x2a2e30, 1).fillRect(x0 * PPM, y0 * PPM + 5, (x1 - x0) * PPM, (y1 - y0) * PPM - 10);
    for (let i = 0; i < 70; i++) {
      const sx = x0 + this.rand() * (x1 - x0), side = this.rand() < 0.6 ? 1 : -1, sy = (y0 + y1) / 2 + side * (0.2 + this.rand() * 1.2), s = 2 + this.rand() * 4;
      g.fillStyle(this.rand() < 0.7 ? 0xc6dce2 : 0x8aa6b0, 0.9).fillTriangle(sx * PPM, sy * PPM, sx * PPM + s, sy * PPM + 1, sx * PPM + 1, sy * PPM + s);
    }
    for (let i = 0; i < 14; i++) this.particles.push({ x: x0 + this.rand() * (x1 - x0), y: (y0 + y1) / 2, vx: (this.rand() - 0.5) * 2, vy: (this.rand() - 0.3) * 3, life: 0.5, max: 0.5, c: 0xd8eef2, size: 3 });
  }
  private dust(x: number, y: number, a: number, c: number, n: number) {
    for (let i = 0; i < n; i++) { const b = a + Math.PI + (this.rand() - 0.5) * 1.6, s = 0.5 + this.rand() * 1.8; this.particles.push({ x, y, vx: Math.cos(b) * s, vy: Math.sin(b) * s, life: 0.5, max: 0.5, c, size: 4 + this.rand() * 5 }); }
  }
  private spark(x: number, y: number, a: number, n: number) {
    for (let i = 0; i < n; i++) { const b = a + Math.PI + (this.rand() - 0.5) * 2.2, s = 3 + this.rand() * 6; this.particles.push({ x, y, vx: Math.cos(b) * s, vy: Math.sin(b) * s, life: 0.12, max: 0.12, c: 0xffd27a, size: 2 }); }
  }
  private bleedFx(x: number, y: number, a: number, n: number) {
    for (let i = 0; i < n; i++) { const b = a + (this.rand() - 0.5) * 0.8, s = 1 + this.rand() * 3; this.particles.push({ x, y, vx: Math.cos(b) * s, vy: Math.sin(b) * s, life: 0.3, max: 0.3, c: 0x7a1410, size: 3 + this.rand() * 3 }); }
    this.decals.fillStyle(0x5a120e, 0.8).fillCircle((x + Math.cos(a) * 0.5) * PPM, (y + Math.sin(a) * 0.5) * PPM, 4 + this.rand() * 8);
  }
  private startCombat() { if (!this.combat) { this.combat = true; stopMusic(5000); } }
  private enemiesHear(x: number, y: number, loud: number) {
    for (const e of this.enemies) if (e.alive && Math.hypot(e.x - x, e.y - y) < loud) { e.heard = 1; e.seen = Math.max(e.seen, 0.5); }
  }

  // ------------------------------------------------------------------ damage to you
  private takeHit(dmg: number, by: string) {
    const r = this.rand(), zone: Zone = r < 0.07 ? 'head' : r < 0.42 ? 'thorax' : r < 0.55 ? 'stomach' : r < 0.67 ? 'larm' : r < 0.79 ? 'rarm' : r < 0.9 ? 'lleg' : 'rleg';
    this.hitFlash = 0.55; this.cameras.main.shake(140, 0.006 * settings.shake);
    sfxFlesh();
    if (zone === 'thorax' && this.rand() < 0.72) { this.hp.thorax -= 5; this.say('Plate took it'); }   // class 4 plate
    else {
      this.damage(zone, dmg);
      if (this.rand() < 0.65) this.bleeds.push({ zone, rate: dmg > 30 ? 1.8 : 0.6 });
    }
    this.refreshBody();
    if (this.hp.head <= 0 || this.hp.thorax <= 0) this.end('kia', by);
  }
  private damage(zone: Zone, dmg: number) {
    if (this.hp[zone] > 0) { const left = this.hp[zone] - dmg; this.hp[zone] = Math.max(0, left); if (left >= 0) return; dmg = -left; }
    // a blacked-out limb spreads further damage over the body
    if (zone === 'head' || zone === 'thorax') return;
    this.hp.thorax -= dmg * 0.35; this.hp.stomach = Math.max(0, this.hp.stomach - dmg * 0.35);
  }
  private refreshBody() {
    const z: Partial<Record<Zone, ZoneState>> = {};
    (Object.keys(ZONE_HP) as Zone[]).forEach((k) => { const f = this.hp[k] / ZONE_HP[k]; z[k] = f <= 0 ? 'black' : f < 0.35 ? 'crit' : f < 0.8 ? 'hurt' : 'ok'; });
    const heavy = this.bleeds.some((b) => b.rate > 1), st: [string, string][] = [];
    if (this.bleeds.length) st.push([heavy ? 'Heavy bleed' : 'Light bleed', heavy ? '#E0483E' : '#E8772E']);
    if (this.hp.lleg < 30 || this.hp.rleg < 30) st.push(['Leg injured · slowed', '#E8772E']);
    this.hud.body(z, st);
  }
  private hurtLevel() {
    const tot = (Object.keys(ZONE_HP) as Zone[]).reduce((s, k) => s + this.hp[k] / ZONE_HP[k], 0) / 7;
    return Math.min(1, (1 - tot) * 1.6 + this.bleeds.reduce((s, b) => s + b.rate, 0) * 0.08);
  }

  private end(outcome: RaidResult['outcome'], killedBy?: string) {
    if (this.over) return; this.over = true; stopMusic(1500); this.xh.set(0, 0, 0, false, false);
    const zone = this.L.zones.find((z) => inRect(this.x, this.y, z.rect));
    this.onEnd({ outcome, place: zone?.name || 'Main Street', time: RAID_SECONDS - Math.max(0, this.left), shots: this.shots, hits: this.hitsDone, kills: this.kills, killedBy });
  }

  // ------------------------------------------------------------------ the frame
  update(_: number, deltaMs: number) {
    if (this.over) return;
    const p = this.input.activePointer; p.updateWorldPoint(this.cameras.main);
    if (this.paused) { this.xh.set(p.x, p.y, 0, false, false); return; }
    const dt = Math.min(0.05, deltaMs / 1000), k = this.keys, L = this.L, cam = this.cameras.main;
    this.elapsed += dt; this.left -= dt; this.hud.clock(this.left); if (this.left <= 0) return this.end('mia');
    this.stanceT = Math.max(0, this.stanceT - dt); this.swapT = Math.max(0, this.swapT - dt);

    // --- input → intent
    let ix = (k.D.isDown ? 1 : 0) - (k.A.isDown ? 1 : 0), iy = (k.S.isDown ? 1 : 0) - (k.W.isDown ? 1 : 0);
    const il = Math.hypot(ix, iy); if (il) { ix /= il; iy /= il; }
    const adsWanted = settings.adsToggle ? this.adsToggled : p.rightButtonDown();
    const legs = Math.min(this.hp.lleg / ZONE_HP.lleg, this.hp.rleg / ZONE_HP.rleg);
    if (k.SHIFT.isDown && il > 0 && this.stance === 'crouch') this.setStance('stand');   // sprinting stands you up
    const running = k.SHIFT.isDown && il > 0 && this.stance === 'stand' && this.stam > 0.05 && legs > 0.3 && !adsWanted;
    if (running) this.lastRun = this.elapsed;
    this.ads += ((adsWanted && !running && this.swapT <= 0 ? 1 : 0) - this.ads) * Math.min(1, (dt / this.gun.def.adsTime) * 2.2);
    const leanWant = settings.leanToggle ? this.leanDir : (k.E.isDown ? 1 : 0) - (k.Q.isDown ? 1 : 0);
    if (running) this.leanDir = 0;
    this.lean += ((running ? 0 : leanWant) - this.lean) * Math.min(1, dt * 8);

    // --- movement with weight: speed up and slow down over time, never instant
    const base = this.stance === 'prone' ? 0.45 : this.stance === 'crouch' ? 0.9 : running ? 4.3 : 1.55;
    const maxV = base * this.gun.def.speed * (1 - 0.45 * this.ads) * (legs < 0.3 ? 0.55 : legs < 0.8 ? 0.85 : 1) * (this.stanceT > 0 ? 0.3 : 1);
    const accel = il ? (running ? 4.5 : 6) : 9;
    this.vx += (ix * maxV - this.vx) * Math.min(1, dt * accel); this.vy += (iy * maxV - this.vy) * Math.min(1, dt * accel);
    this.stam = Phaser.Math.Clamp(this.stam + (running ? -0.11 : 0.07) * dt, 0, 1); this.hud.stamina(this.stam);
    const ox = this.x, oy = this.y;
    [this.x, this.y] = this.collide(this.x + this.vx * dt, this.y + this.vy * dt);
    const moved = Math.hypot(this.x - ox, this.y - oy), speed = moved / dt;
    // footsteps: heavy thumps, louder and shakier when running
    this.stepAcc += moved;
    const stride = running ? 1.35 : this.stance === 'prone' ? 0.9 : this.stance === 'crouch' ? 0.6 : 0.8;
    if (this.stepAcc >= stride) {
      this.stepAcc = 0;
      const surf = L.surfaces.find((s) => inRect(this.x, this.y, s.r))?.s ?? 'concrete';
      if (this.stance !== 'prone') sfxStep(surf, running);
      if (running) cam.shake(110, 0.0028 * settings.shake);
      this.bus.emit('step', { x: this.x, y: this.y, surface: surf, run: running });
    }

    // --- aim: the body turns toward the cursor at a limited rate (heavier guns turn slower)
    this.aim = Math.atan2(p.worldY / PPM - this.y, p.worldX / PPM - this.x);
    const turn = 520 * D2R * this.gun.def.turn * (1 - 0.35 * this.ads) * (this.stance === 'prone' ? 0.45 : 1) * dt;
    this.facing += Phaser.Math.Clamp(wrapAngle(this.aim - this.facing), -turn, turn);
    const sway = (this.stam < 0.3 ? 2 : 1) * (this.hp.larm < 30 || this.hp.rarm < 30 ? 1.6 : 1) * (1 - 0.6 * this.ads) * 0.006;
    this.facing += Math.sin(this.elapsed * 1.3) * sway * dt * 6;
    this.kick = Math.max(0, this.kick - dt * 60);
    const [vx0, vy0] = this.viewOrigin();
    const fwd = this.stance === 'prone' ? FWD.prone : FWD.stand;
    const bob = speed > 0.2 && this.stance !== 'prone' ? Math.sin(this.elapsed * (running ? 11 : 7)) * (running ? 3 : 1.2) : 0;
    this.player.setPosition(vx0 * PPM - Math.cos(this.facing) * this.kick, vy0 * PPM - Math.sin(this.facing) * this.kick + bob)
      .setRotation(this.facing - fwd + this.lean * 0.12);

    // --- shooting
    this.trigger = p.leftButtonDown();
    const g = this.gun;
    if (this.trigger && (g.mode === 'AUTO' || !this.triggerWas)) this.fire();
    this.triggerWas = this.trigger;
    const wasReloading = g.reloading, rounds = g.loaded.rounds, shellT = g.shellTimer;
    g.update(dt, this.trigger);
    if (wasReloading !== g.reloading || rounds !== g.loaded.rounds) this.hudDirty = true;
    if (g.def.perShell && shellT > 0 && g.shellTimer > shellT) sfxReload('shell');

    // --- camera: true scale; slides toward the aim, much further when aiming down sights
    const dCur = Math.min(Math.hypot(p.worldX / PPM - this.x, p.worldY / PPM - this.y), 6 + 6 * this.ads);
    const look = 0.35 + 0.35 * this.ads;
    const tx = (vx0 + Math.cos(this.aim) * dCur * look) * PPM, ty = (vy0 + Math.sin(this.aim) * dCur * look) * PPM;
    cam.scrollX += (tx - cam.width / 2 - cam.scrollX) * Math.min(1, dt * 4.5);
    cam.scrollY += (ty - cam.height / 2 - cam.scrollY) * Math.min(1, dt * 4.5);

    // --- doors swing
    let doorsMoved = false;
    for (const d of this.doors) { const dd = wrapAngle(d.target - d.ang); if (Math.abs(dd) > 0.001) { d.ang += Phaser.Math.Clamp(dd, -dt * 7, dt * 7); doorsMoved = true; } }
    if (doorsMoved) this.rebuildSolids();
    this.drawDoors();

    // --- roof / awning fade, location callouts
    this.roof.setAlpha(Phaser.Math.Linear(this.roof.alpha, inRect(this.x, this.y, L.roof.inside) ? 0 : 1, Math.min(1, dt * 5)));
    this.awning.setAlpha(Phaser.Math.Linear(this.awning.alpha, inRect(this.x, this.y, L.awning.under) ? 0.2 : 1, Math.min(1, dt * 5)));
    const zone = L.zones.find((z) => inRect(this.x, this.y, z.rect)); if (zone) this.hud.location(zone.name, zone.area);

    // --- what you can see: a soft cone like the concept boards; outside it depends on light and weather
    this.drawLight(vx0, vy0);

    // --- enemies
    for (const e of this.enemies) this.updateEnemy(e, dt, vx0, vy0);
    if (this.over) return;

    // --- injuries: bleeding, heartbeat, blood at the edges
    if (this.bleeds.length) {
      for (const b of this.bleeds) this.damage(b.zone, b.rate * dt);
      if (this.rand() < dt * 1.5) this.decals.fillStyle(0x5a120e, 0.7).fillCircle((this.x + (this.rand() - 0.5) * 0.3) * PPM, (this.y + (this.rand() - 0.5) * 0.3) * PPM, 2 + this.rand() * 5);
      if (Math.floor(this.elapsed * 2) !== Math.floor((this.elapsed - dt) * 2)) this.refreshBody();
      if (this.hp.head <= 0 || this.hp.thorax <= 0) return this.end('kia', 'bled out');
    }
    const hurt = this.hurtLevel(); this.hitFlash = Math.max(0, this.hitFlash - dt * 1.2);
    this.beatT -= dt; let beat = false;
    if (hurt > 0.35 && this.beatT <= 0) { this.beatT = 1.25 - hurt * 0.55; sfxHeartbeat(Math.min(1, hurt)); beat = true; }
    this.blood.update(hurt * 0.85, this.hitFlash, dt, beat);

    // --- extraction
    if (inRect(this.x, this.y, EXTRACT)) {
      this.extractT += dt; this.hud.objective(true, 'EXTRACT · EAST ROAD', (8 - this.extractT).toFixed(1), this.extractT / 8);
      if (this.extractT >= 8) return this.end('extracted');
    } else { this.extractT = 0; this.hud.objective(this.x > 24, 'EXTRACT · EAST ROAD', `${Math.max(0, Math.round(EXTRACT[0] - this.x))} m`, 0); }

    // --- effects + crosshair (on the edge of the real shot cone at the cursor's distance)
    this.drawEffects(dt, vx0, vy0);
    const sc = this.spreadCtx(), now = g.spread(sc), best = g.spread({ ...sc, ads: 1, speed: 0, running: false }) - g.bloom * 0.55;
    this.xh.set(p.x, p.y, (now - best) / Math.max(0.15, best * 2.5), this.ads > 0.6);
    // --- HUD
    if (this.noteT > 0) { this.noteT -= dt; if (this.noteT <= 0) { this.note = ''; this.hudDirty = true; } }
    if (this.hudDirty) {
      this.hudDirty = false;
      const gd = g.def, note = g.reloading ? (gd.perShell ? 'Loading shells…' : 'Reloading…') : this.swapT > 0 ? 'Switching…' : this.note;
      const mags = gd.perShell ? [{ f: g.loaded.rounds / gd.mag, est: false }] : [{ f: g.loaded.rounds / gd.mag, est: g.loaded.est }, ...g.mags.map((m) => ({ f: m.rounds / gd.mag, est: m.est }))];
      this.hud.weapon(gd.id, gd.name, gd.modes, g.mode, mags, 0, note, gd.perShell ? g.spareShells : undefined);
    }
    this.hud.heading(this.facing / D2R + 90);
    this.dbg.set({ fps: Math.round(this.game.loop.actualFps), pos: `${this.x.toFixed(1)}, ${this.y.toFixed(1)} m`, speed: `${speed.toFixed(2)} m/s`, stance: this.stance,
      ads: this.ads.toFixed(2), spread: `${g.spread(this.spreadCtx()).toFixed(2)}°`, light: this.light, enemies: this.enemies.map((e) => `${e.alive ? 'alive' : 'dead'} seen=${e.seen.toFixed(2)} vis=${e.vis.toFixed(1)}`).join(' | ') });
    this.drawDebug();
  }

  private collide(nx: number, ny: number): [number, number] {
    const r = this.stance === 'prone' ? 0.3 : 0.24;
    for (const [x0, y0, x1, y1] of this.moveSolids) {
      const cx = Phaser.Math.Clamp(nx, x0, x1), cy = Phaser.Math.Clamp(ny, y0, y1), dx = nx - cx, dy = ny - cy, d = Math.hypot(dx, dy);
      if (d < r) {
        if (d > 1e-4) { nx = cx + (dx / d) * r; ny = cy + (dy / d) * r; }
        else { const c: [number, number][] = [[x0 - r, ny], [x1 + r, ny], [nx, y0 - r], [nx, y1 + r]]; [nx, ny] = c.sort((a, b) => Math.hypot(a[0] - nx, a[1] - ny) - Math.hypot(b[0] - nx, b[1] - ny))[0]; }
      }
    }
    return [Phaser.Math.Clamp(nx, r, this.L.w - r), Phaser.Math.Clamp(ny, r, this.L.h - r)];
  }

  private updateEnemy(e: Enemy, dt: number, vx0: number, vy0: number) {
    const visible = pointInPoly(e.x, e.y, this.poly) || pointInPoly(e.x, e.y, this.circ);
    e.vis += ((visible ? 1 : 0) - e.vis) * Math.min(1, dt * 10);
    e.s.setAlpha(e.vis).setPosition(e.x * PPM, e.y * PPM).setRotation(e.facing - FWD.stand);
    if (!e.alive) return;
    const dx = vx0 - e.x, dy = vy0 - e.y, dist = Math.hypot(dx, dy), ang = Math.atan2(dy, dx);
    const los = dist < 45 && clearSight(this.solids, e.x, e.y, vx0, vy0);
    // Flashlight, Ready or Not style: an enemy caught in the beam spots you quicker, and one facing you sees the
    // light from further off. You also see them first in the beam, so it cuts both ways.
    const lit = this.torch && this.cond.torch > 0, inBeam = lit && Math.abs(wrapAngle(Math.atan2(e.y - this.y, e.x - this.x) - this.facing)) < 20 * D2R && dist < 30;
    const seesLight = lit && Math.abs(wrapAngle(ang - e.facing)) < 1.0;
    const spot = inBeam ? 1.6 : seesLight ? Math.max(this.cond.enemySpot, 0.9) : this.cond.enemySpot;
    const inView = Math.abs(wrapAngle(ang - e.facing)) < 1.25 || dist < 3;
    const exposure = (this.stance === 'prone' ? 0.35 : this.stance === 'crouch' ? 0.65 : 1) * (Math.hypot(this.vx, this.vy) > 0.3 ? 1.3 : 0.8) * spot;
    if (los && (inView || e.seen > 0.2)) e.seen = Math.min(2, e.seen + dt * exposure * (dist < 8 ? 2.2 : dist < 20 ? 1.2 : 0.6));
    else e.seen = Math.max(0, e.seen - dt * 0.35);
    if (e.heard > 0) { e.heard -= dt * 0.3; e.facing += Phaser.Math.Clamp(wrapAngle(ang - e.facing), -dt * 2, dt * 2); }
    if (e.seen > 0.3 && los) e.facing += Phaser.Math.Clamp(wrapAngle(ang - e.facing), -dt * 2.6, dt * 2.6);
    e.cool -= dt;
    if (e.seen >= 1 && los && e.cool <= 0 && Math.abs(wrapAngle(ang - e.facing)) < 0.2) {
      e.cool = 0.9 + this.rand() * 1.0; this.startCombat();
      sfxGun({ power: 1.15, suppressed: false, distance: dist, pan: Phaser.Math.Clamp((e.x - this.x) / 12, -1, 1) });
      const err = (this.rand() - 0.5) * (0.05 + dist * 0.004 + (Math.hypot(this.vx, this.vy) > 0.5 ? 0.05 : 0)), a = e.facing + err;
      const tr = traceShot(this.solids, [{ id: 'player', x: vx0, y: vy0, r: this.stance === 'prone' ? 0.3 : 0.25, lowCover: this.stance !== 'stand' }], e.x + Math.cos(a) * 0.7, e.y + Math.sin(a) * 0.7, a, 80, 0.72);
      this.tracers.push({ x0: e.x + Math.cos(a) * 0.7, y0: e.y + Math.sin(a) * 0.7, x1: e.x + Math.cos(a) * tr.end, y1: e.y + Math.sin(a) * tr.end, t: 0.06, c: 0xffb070 });
      for (const ev of tr.events) this.impact(ev.x, ev.y, ev.m, ev.through, a, ev.id);
      if (tr.hit) this.takeHit(44 * tr.hit.energy, 'Coalition rifleman · SV-47');
    }
  }

  // ------------------------------------------------------------------ drawing
  private drawDoors() {
    const g = this.doorG; g.clear();
    for (const d of this.doors) {
      const ex = d.hx + Math.cos(d.ang) * d.len, ey = d.hy + Math.sin(d.ang) * d.len;
      g.lineStyle(9, 0x241c16, 1).lineBetween(d.hx * PPM, d.hy * PPM, ex * PPM, ey * PPM);
      g.lineStyle(5, d.id === 'front' ? 0x6a8a96 : 0x7a5a3c, 1).lineBetween(d.hx * PPM, d.hy * PPM, ex * PPM, ey * PPM);
      g.fillStyle(0x3a3a3a, 1).fillCircle(d.hx * PPM, d.hy * PPM, 5);
    }
  }
  private drawLight(vx0: number, vy0: number) {
    const c = this.cond, half = (this.ads > 0.5 ? 38 : 55) * D2R, soft = 14 * D2R, torch = this.torch && c.torch > 0;
    const beamRange = this.light === 'night' ? 24 : 16, beamHalf = 20 * D2R;
    // what you can actually see (used for showing enemies): the cone, plus the beam's reach at night
    const range = (a: number) => (torch && Math.abs(wrapAngle(a - this.facing)) < beamHalf ? Math.max(c.range, beamRange) : c.range);
    this.poly = visibility(this.solids, vx0, vy0, this.facing, half, range, 150);
    this.circ = circleVisibility(this.solids, vx0, vy0, 1.5, 40);
    // the light map: soft edges (extra rays outside the cone that fade out), far end fading with distance
    const L = this.lit; L.begin();
    const wide = visibility(this.solids, vx0, vy0, this.facing, half + soft, () => c.range, 170).slice(1);
    L.cone(vx0, vy0, wide, Math.round(170 * soft / (2 * (half + soft))) + 2, c.range);
    L.pool(vx0, vy0, circleVisibility(this.solids, vx0, vy0, 2.2, 40), this.light === 'night' ? 0x101418 : 0x2a2a2a);
    if (torch) L.beam(vx0, vy0, visibility(this.solids, vx0, vy0, this.facing, beamHalf, () => beamRange, 60).slice(1), beamRange, this.light === 'night' ? 1 : 0.6);
    if (this.flash > 0) L.pool(vx0 + Math.cos(this.facing) * 0.8, vy0 + Math.sin(this.facing) * 0.8, circleVisibility(this.solids, vx0 + Math.cos(this.facing) * 0.8, vy0 + Math.sin(this.facing) * 0.8, 4, 32), this.gun.def.suppressed ? 0x302a20 : 0x806a48);
    L.end();
  }
  private drawEffects(dt: number, vx0: number, vy0: number) {
    const g = this.fxg; g.clear();
    this.lit.rain(g, dt, this.L.roof.inside);
    this.tracers = this.tracers.filter((t) => (t.t -= dt) > 0);
    for (const t of this.tracers) g.lineStyle(2, t.c, Math.min(1, t.t * 20)).lineBetween(t.x0 * PPM, t.y0 * PPM, t.x1 * PPM, t.y1 * PPM);
    this.particles = this.particles.filter((q) => (q.life -= dt) > 0);
    for (const q of this.particles) { q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.92; q.vy *= 0.92; g.fillStyle(q.c, q.life / q.max).fillCircle(q.x * PPM, q.y * PPM, q.size * (q.c === 0xffd27a ? 1 : 1 + (1 - q.life / q.max))); }
    if (this.flash > 0) {
      this.flash -= dt;
      const mx = (vx0 + Math.cos(this.facing) * 0.82) * PPM, my = (vy0 + Math.sin(this.facing) * 0.82) * PPM, big = this.gun.def.suppressed ? 0.4 : 1;
      g.fillStyle(0xfff2c0, 0.9).fillCircle(mx, my, 10 * big);
      g.fillStyle(0xffb050, 0.6).fillTriangle(mx, my, mx + Math.cos(this.facing - 0.25) * 34 * big, my + Math.sin(this.facing - 0.25) * 34 * big, mx + Math.cos(this.facing + 0.25) * 34 * big, my + Math.sin(this.facing + 0.25) * 34 * big);
    }
    for (const pl of this.plates) if (pl.hit > 0) { pl.hit -= dt; g.fillStyle(0xffffff, pl.hit * 3).fillCircle(pl.x * PPM, pl.y * PPM, 0.22 * PPM); }
    const nearDoor = this.doors.some((d) => Math.hypot(this.x - (d.hx + Math.cos(d.closed) * d.len / 2), this.y - (d.hy + Math.sin(d.closed) * d.len / 2)) < 1.4);
    const nearRack = Math.hypot(this.x - RACK.x, this.y - RACK.y) < 1.6;
    if ((nearDoor || nearRack) && !this.note) this.say(nearRack ? 'F · Swap rifle at the rack' : 'F · Door');
  }
  private drawDebug() {
    const g = this.dbgG; g.clear(); if (!this.dbg.on) return;
    const col: Record<string, number> = { brick: 0xff5050, wood: 0xffb050, door: 0xffd050, glass: 0x50d0ff, car: 0xc050ff, low: 0x50ff80 };
    for (const s of this.solids) g.lineStyle(2, col[s.m] ?? 0xffffff, 0.9).strokeRect(s.r[0] * PPM, s.r[1] * PPM, (s.r[2] - s.r[0]) * PPM, (s.r[3] - s.r[1]) * PPM);
    for (const e of this.enemies) g.lineStyle(2, 0xff3030, 0.8).strokeCircle(e.x * PPM, e.y * PPM, 0.28 * PPM);
  }
}
