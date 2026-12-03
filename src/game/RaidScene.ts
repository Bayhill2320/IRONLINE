// 0.3 raid: Marlow, Main Street (about 120 x 80 m), true scale (96 px = 1 m), with Coalition squads.
// Game rules live in src/sim (pure, tested); this scene handles input, drawing, sound and feel.
import Phaser from 'phaser';
import { Hud, ZoneState } from '../ui/hud';
import { BloodVignette, Crosshair, Debug } from '../ui/overlays';
import { EXPLORE_TRACKS, playMusic, sfxBoom, sfxClick, sfxClunk, sfxDoor, sfxFlash, sfxFlesh, sfxGlass, sfxGun, sfxHeartbeat, sfxHiss, sfxImpact, sfxMed, sfxPin,
  sfxReload, sfxStep, sfxToss, stopMusic } from '../audio';
import { settings } from '../settings';
import { EventBus } from '../core/events';
import { makeRng } from '../core/rng';
import { PRIMARIES, WEAPONS } from '../data/weapons';
import { Gun, SpreadCtx, Stance } from '../sim/weapon';
import { clearSight, Material, Solid, Target, traceShot } from '../sim/ballistics';
import { conditions, Conditions, Light, Weather, visibility, circleVisibility } from '../sim/vision';
import { inRect, pointInPoly, Pt, Rect, wrapAngle } from '../sim/geom';
import { Nav } from '../sim/nav';
import { AI, Agent, AIWorld, armAgent, hear, makeAgent, makeSquad, Role, Squad, think } from '../sim/ai';
import { apply as applyMed, armsHurt, Body, cantUse, damage, felt, hitZone, legsHurt, MED, MedId, MEDS, NAMES, newBody, tick as tickBody, treat, Zone, ZONE_HP, ZONES } from '../sim/medical';
import { fragDamage, NADE, Nade, NadeKind, shielding, Smoke, smokeBlocks, smokeRadius, smokeRange, stepNade, throwNade } from '../sim/grenade';
import { Lighting } from './lighting';
import { reloadFrame, Rig, UpperFrame } from './rig';
import { HealthMenu, Procedure } from '../ui/health';
import { composeSheets, layersFor, preloadLayers } from './wear';
import { AMMO_FOR, item } from '../data/items';
import { withMods } from '../data/weapons';
import { LOOT_SPOTS } from '../data/lootspots';
import { ALL, add as kitAdd, burden, clone, count as kitCount, Kit, mk, QUICK, Stack, take as kitTake } from '../sim/inventory';
import { coalitionKit, LootKind, rollLoot } from '../sim/economy';
import { Loot, move as invMove, quickMove, takeAll, toLoot } from '../sim/transfer';
import type { Risk } from '../sim/profile';

const PPM = 96, D2R = Math.PI / 180;
const FWD = { stand: 40 * D2R, prone: 0 };          // the art faces 40° (standing) / 0° (prone)
const RAID_SECONDS = 25 * 60;
/** Chance a plate of this class stops a rifle round (by armour class). */
const PLATE: Record<number, number> = { 0: 0, 2: 0.35, 3: 0.55, 4: 0.72, 5: 0.85, 6: 0.92 };
const UNARMED = Gun.fromRounds({ ...WEAPONS.p19, name: 'UNARMED' }, 0).gun;

interface Level {
  w: number; h: number; colliders: { r: Rect; m: Material; win?: number; tree?: number }[];
  ground: { tile: number; cols: number; rows: number; path: string };
  windows: { id: number; r: Rect; broken: boolean }[];
  doors: { id: string; hinge: [number, number]; len: number; closed: number; open: number; start: string }[];
  surfaces: { r: Rect; s: string }[]; zones: { name: string | null; area: string; rect: Rect }[];
  roofs: { id: string; img: string; x: number; y: number; inside: Rect }[];
  awnings: { img: string; x: number; y: number; under: Rect }[];
  trees: { x: number; y: number; r: number; img: number }[];
  extracts: { name: string; r: Rect }[];
  squads: { id: string; members: [number, number, number][]; patrol: Pt[] }[];
  player: [number, number]; rack: [number, number];
}
export interface RaidResult { outcome: 'extracted' | 'kia' | 'mia' | 'quit'; place: string; time: number; shots: number; hits: number; kills: number; killedBy?: string; kit: Kit; extract?: string; fatal?: string; }
interface Door { id: string; hx: number; hy: number; len: number; closed: number; open: number; ang: number; target: number; }
interface Foe { kit: ReturnType<typeof coalitionKit>; key: string; a: Agent; s: Rig; vis: number; stepAcc: number; blind: number; inside: number; ox: number; oy: number; contact?: number; supp: number; flinch: number; throwT: number; px: number; py: number; vx: number; vy: number; dead: boolean }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; c: number; size: number; }

export class RaidScene extends Phaser.Scene {
  private L!: Level; private hud!: Hud; private xh!: Crosshair; private blood!: BloodVignette; private dbg!: Debug; private loading!: HTMLDivElement; private flashed!: HTMLDivElement;
  private onEnd!: (r: RaidResult) => void; private bus = new EventBus(); private rand = makeRng(Date.now() & 0xffff);
  private light: Light = 'day'; private weather: Weather = 'overcast'; private cond!: Conditions; private lit!: Lighting;
  // world
  private moveSolids: Rect[] = []; private solids: Solid[] = []; private doors: Door[] = []; private nav!: Nav;
  private windows: Level['windows'] = [];
  // drawing
  private rig!: Rig; private hm!: HealthMenu; private flinchT = 0; private throwAnim = 9; private doorT = 0; private reloadTotal = 1; private magDropped = true;
  private casings: { x: number; y: number; vx: number; vy: number; t: number; c: number; delay: number }[] = []; private roll = 0; private roofs: { img: Phaser.GameObjects.Image; inside: Rect }[] = []; private awnings: { img: Phaser.GameObjects.Image; under: Rect }[] = [];
  private canopies: { img: Phaser.GameObjects.Image; x: number; y: number; r: number }[] = [];
  private decals!: Phaser.GameObjects.Graphics; private doorG!: Phaser.GameObjects.Graphics; private fxg!: Phaser.GameObjects.Graphics; private smokeG!: Phaser.GameObjects.Graphics; private dbgG!: Phaser.GameObjects.Graphics;
  private particles: Particle[] = []; private tracers: { x0: number; y0: number; x1: number; y1: number; t: number; c: number }[] = [];
  private flash = 0;
  // player state (metres, radians)
  private x = 0; private y = 0; private vx = 0; private vy = 0; private facing = 0; private aim = 0;
  private stance: Stance = 'stand'; private stanceT = 0; private lean = 0; private leanDir = 0; private ads = 0; private adsToggled = false;
  private stam = 1; private stepAcc = 0; private lastRun = -9; private torch = false; private kick = 0;
  private guns: (Gun | null)[] = []; private gunUid: (number | null)[] = []; private kit!: Kit; private risk: Risk = 'standard';
  private loots: (Loot & { kind2?: LootKind; seed?: number; opened?: boolean })[] = []; private looting: (typeof this.loots)[number] | null = null; private searchT = -1; private lastExtract = ''; private gi = 0; private swapT = 0; private trigger = false; private triggerWas = false;
  private body: Body = newBody(); private hitFlash = 0; private beatT = 0; private blind = 0;
  private using: { id: MedId; t: number } | null = null;
  private nadeSel: NadeKind = 'frag'; private gHeld = -1; private throwT = 0;
  private nades: Nade[] = []; private smokes: Smoke[] = [];
  private foes: Foe[] = []; private squads: Squad[] = []; private elapsed = 0; private left = RAID_SECONDS; private heat = 1;
  private shots = 0; private hitsDone = 0; private kills = 0; private extractT = 0; private over = false; private combat = false; private paused = false;
  private poly: Pt[] = []; private circ: Pt[] = []; private hudDirty = true; private note = ''; private noteT = 0; private killedBy = 'Coalition rifleman · SV-47';
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;

  constructor() { super('raid'); }

  init(data: { hudParent: HTMLElement; onEnd: (r: RaidResult) => void; kit: Kit; risk: Risk; light?: Light; weather?: Weather }) {
    this.onEnd = data.onEnd; this.kit = clone(data.kit); this.risk = data.risk;
    this.blood = new BloodVignette(data.hudParent);       // under the HUD
    this.hud = new Hud(data.hudParent);
    this.xh = new Crosshair(data.hudParent);
    this.dbg = new Debug(data.hudParent);
    this.hm = new HealthMenu(data.hudParent, () => ({ body: this.body, meds: this.medCounts(ALL), kit: this.kit, loot: this.looting, searching: this.searchT >= 0 ? this.searchT / 1.4 : null }),
      (pr) => this.procDone(pr), (t) => this.say(t), {
        move: (a, b) => { const m = invMove(this.kit, this.looting ?? this.groundPile(), a, b); if (m) this.say(m); this.kitChanged(); },
        quick: (a) => { const m = quickMove(this.kit, this.looting, a); if (m) this.say(m); this.kitChanged(); },
        takeAll: () => { if (this.looting) { takeAll(this.kit, this.looting); this.kitChanged(); } },
        drop: (a) => { const g = this.groundPile(); invMove(this.kit, g, a, `loot:${g.items.length}`); this.looting = g; this.kitChanged(); },
      });
    this.flashed = document.createElement('div'); this.flashed.className = 'flashed overlay'; data.hudParent.prepend(this.flashed);
    this.loading = document.createElement('div'); this.loading.className = 'screen'; this.loading.style.background = '#050607';
    this.loading.innerHTML = '<p style="font:500 15px var(--head);letter-spacing:.3em;color:var(--mut)">MARLOW · MAIN STREET <span class="pct"></span></p>';
    data.hudParent.append(this.loading);
    const h = location.hash, r = Math.random();
    this.light = h.includes('night') ? 'night' : h.includes('dusk') ? 'dusk' : h.includes('day') ? 'day' : data.light ?? (r < 0.5 ? 'day' : r < 0.85 ? 'dusk' : 'night');
    const w = Math.random();
    this.weather = h.includes('rain') ? 'rain' : h.includes('fog') ? 'fog' : h.includes('clear') ? 'clear' : h.includes('overcast') ? 'overcast'
      : data.weather ?? (w < 0.45 ? 'overcast' : w < 0.65 ? 'clear' : w < 0.85 ? 'rain' : 'fog');
    this.cond = conditions(this.light, this.weather);
    Object.assign(this, { foes: [], squads: [], particles: [], tracers: [], nades: [], smokes: [], roofs: [], awnings: [], canopies: [], body: newBody(), elapsed: 0, left: RAID_SECONDS, heat: 1,
      shots: 0, hitsDone: 0, kills: 0, extractT: 0, over: false, combat: false, paused: false, stance: 'stand', lean: 0, ads: 0, adsToggled: false, stam: 1, vx: 0, vy: 0,
      torch: this.light === 'night', casings: [], flinchT: 0, throwAnim: 9, doorT: 0, roll: 0, magDropped: true, gi: 0, swapT: 0, hitFlash: 0, leanDir: 0, blind: 0, using: null, gHeld: -1, throwT: 0, nadeSel: 'frag' });
    this.loots = []; this.looting = null; this.searchT = -1;
    this.guns = [null, null]; this.gunUid = [null, null]; this.buildGuns();
    this.gi = this.guns[0] ? 0 : 1;
  }

  preload() {
    const B = import.meta.env.BASE_URL + 'assets/';
    this.load.on('progress', (v: number) => { const p = this.loading.querySelector('.pct'); if (p) p.textContent = `· ${Math.round(v * 100)}%`; });
    this.load.once('filecomplete-json-marlow', (_k: string, _t: string, L: Level) => {
      for (let y = 0; y < L.ground.rows; y++) for (let x = 0; x < L.ground.cols; x++) this.load.image(`g_${x}_${y}`, B + L.ground.path.replace('{x}', String(x)).replace('{y}', String(y)));
      for (const r of L.roofs) this.load.image(`roof_${r.id}`, `${B}img/${r.img}`);
      for (const a of L.awnings) this.load.image(a.img, `${B}img/${a.img}`);
    });
    this.load.json('marlow', B + 'marlow.json');
    const sheet = { frameWidth: 160, frameHeight: 160 };
    preloadLayers(this, B); void sheet;
    for (let i = 0; i < 4; i++) this.load.image(`canopy_${i}`, `${B}img/canopy_${i}.png`);
  }

  create() {
    this.loading.remove();
    this.L = this.cache.json.get('marlow');
    const L = this.L, T = L.ground.tile * PPM;
    this.windows = L.windows.map((w) => ({ ...w }));
    this.doors = L.doors.map((d) => { const a = (d.start === 'open' ? d.open : d.closed) * D2R; return { id: d.id, hx: d.hinge[0], hy: d.hinge[1], len: d.len, closed: d.closed * D2R, open: d.open * D2R, ang: a, target: a }; });
    this.rebuildSolids();
    // AI walking grid: everything solid, with door gaps carved back open
    const gaps: Rect[] = this.doors.map((d) => { const ex = d.hx + Math.cos(d.closed) * d.len, ey = d.hy + Math.sin(d.closed) * d.len; return [Math.min(d.hx, ex) - 0.4, Math.min(d.hy, ey) - 0.4, Math.max(d.hx, ex) + 0.4, Math.max(d.hy, ey) + 0.4]; });
    this.nav = new Nav(L.w, L.h, L.colliders.map((c) => c.r), { passable: gaps });
    for (let y = 0; y < L.ground.rows; y++) for (let x = 0; x < L.ground.cols; x++) this.add.image(x * T, y * T, `g_${x}_${y}`).setOrigin(0);
    this.decals = this.add.graphics().setDepth(4);
    this.drawStatic();
    this.doorG = this.add.graphics().setDepth(9);
    for (const sq of L.squads) {
      const squad = makeSquad(sq.id, sq.patrol); squad.flankSide = sq.id === 'A' ? 1 : -1; this.squads.push(squad);
      sq.members.forEach(([x, y, f], i) => {
        const roles: Role[] = ['point', 'flank', 'cover'];
        const a = armAgent(makeAgent(`${sq.id}${i}`, sq.id, roles[i % 3], x, y, f), i), fk = coalitionKit((Date.now() + i * 977 + sq.id.charCodeAt(0) * 31) & 0xffff), key = `co_${a.id}`;
        composeSheets(this, key, layersFor('co', fk.equip, 'sv47'));
        this.foes.push({ kit: fk, key, a, s: new Rig(this, `${key}_legs`, `${key}_up`, `${key}_prone`, 10).setAlpha(0), vis: 0, stepAcc: 0, blind: 0, inside: -1, ox: x, oy: y, supp: 0, flinch: 0, throwT: 9, px: x, py: y, vx: 0, vy: 0, dead: false });
      });
    }
    [this.x, this.y] = L.player;
    composeSheets(this, 'pl', layersFor('op', this.kit.equip, this.gunId()));
    this.rig = new Rig(this, 'pl_legs', 'pl_up', 'pl_prone', 11);
    this.setupLoot();
    this.fxg = this.add.graphics().setDepth(12);
    for (const r of L.roofs) this.roofs.push({ img: this.add.image(r.x * PPM, r.y * PPM, `roof_${r.id}`).setOrigin(0).setDepth(20), inside: r.inside });
    for (const a of L.awnings) this.awnings.push({ img: this.add.image(a.x * PPM, a.y * PPM, a.img).setOrigin(0).setDepth(20), under: a.under });
    for (const t of L.trees) {
      const img = this.add.image(t.x * PPM, t.y * PPM, `canopy_${t.img}`).setDepth(22).setRotation((t.x * 13 + t.y * 7) % 6.28);
      img.setScale(t.r / (t.img === 3 ? 2.3 : 3.0)); this.canopies.push({ img, x: t.x, y: t.y, r: t.r });
    }
    this.smokeG = this.add.graphics().setDepth(23);
    this.dbgG = this.add.graphics().setDepth(40);
    const cam = this.cameras.main; cam.setBounds(0, 0, L.w * PPM, L.h * PPM); cam.setBackgroundColor('#000');
    cam.setZoom(this.zoomFor()); this.lit = new Lighting(this, this.cond);
    this.scale.on('resize', this.fit, this); cam.centerOn(this.x * PPM, this.y * PPM);

    const kb = this.input.keyboard!;
    this.keys = kb.addKeys('W,A,S,D,SHIFT,C,Z,Q,E,R,H,X,T,F,L,G,B,ONE,TWO,FOUR,FIVE,SIX,SEVEN,EIGHT,ESC,BACKTICK,TAB') as Record<string, Phaser.Input.Keyboard.Key>;
    this.keys.H.on('down', () => this.hud.toggle());
    this.keys.X.on('down', () => { if (this.gun.cycleMode()) { sfxReload('mode'); this.hudDirty = true; } else this.say(`${this.gun.def.name}: ${this.gun.def.modes[0].toLowerCase()} only`); });
    this.keys.C.on('down', () => this.setStance(this.stance === 'crouch' ? 'stand' : 'crouch'));
    this.keys.Z.on('down', () => this.setStance(this.stance === 'prone' ? 'crouch' : 'prone'));
    this.keys.R.on('down', () => { if (this.swapT <= 0 && !this.using && this.gun.reload()) { sfxReload(this.gun.def.perShell ? 'shell' : 'mag'); this.reloadTotal = this.gun.reloadLeft || 1; this.magDropped = !!this.gun.def.perShell; this.hudDirty = true; } });
    this.keys.T.on('down', () => { this.say(`${this.gun.def.name}: ${this.gun.check()}`); });
    this.keys.F.on('down', () => { if (this.hm.open) this.hm.takeAll(); else this.interact(); });
    this.keys.L.on('down', () => { this.torch = !this.torch; sfxClick(); });
    this.keys.B.on('down', () => { const ks: NadeKind[] = ['frag', 'smoke', 'flash']; this.nadeSel = ks[(ks.indexOf(this.nadeSel) + 1) % 3]; sfxReload('mode'); this.hudDirty = true; });
    this.keys.G.on('down', () => { if (this.nades_(this.nadeSel) > 0 && this.throwT <= 0 && !this.using) { this.gHeld = this.elapsed; sfxPin(); } else if (!this.nades_(this.nadeSel)) this.say(`No ${NADE[this.nadeSel].name.toLowerCase()}s left`); });
    this.keys.G.on('up', () => this.releaseNade());
    this.keys.FOUR.on('down', () => this.useMed('bandage')); this.keys.SEVEN.on('down', () => this.useMed('painkillers'));
    for (const k of ['FIVE', 'SIX', 'EIGHT']) this.keys[k].on('down', () => this.say('Tourniquets, splints and surgery: open Health (Tab)'));
    kb.addCapture('TAB');
    this.keys.TAB.on('down', () => { if (this.over || this.paused) return; this.cancelMed(); if (this.hm.open) { this.hm.toggle(false); this.closeLoot(); } else this.hm.show('inv'); this.adsToggled = false; });
    const lean = (d: number) => { if (settings.leanToggle) this.leanDir = this.leanDir === d ? 0 : d; };
    this.keys.Q.on('down', () => lean(-1)); this.keys.E.on('down', () => lean(1));
    this.keys.ONE.on('down', () => this.swapTo(0)); this.keys.TWO.on('down', () => this.swapTo(1));
    this.keys.ESC.on('down', () => { if (this.hm.open) { this.hm.toggle(false); this.closeLoot(); } else this.togglePause(); });
    this.keys.BACKTICK.on('down', () => this.dbg.toggle());
    this.input.mouse?.disableContextMenu();
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => { if (p.rightButtonDown() && settings.adsToggle) this.adsToggled = !this.adsToggled; });

    // what enemies hear
    this.bus.on('shot', (e) => { if (e.by === 'player') this.enemiesHear(e.x, e.y, e.loud, 'shot'); });
    this.bus.on('step', (e) => this.enemiesHear(e.x, e.y, (e.run ? 14 : e.surface === 'gravel' ? 6 : 3.5) * this.cond.hearing, 'step'));
    this.bus.on('glass', (e) => this.enemiesHear(e.x, e.y, 30, 'glass'));
    this.bus.on('boom', (e) => this.enemiesHear(e.x, e.y, e.kind === 'smoke' ? 15 : 70, 'boom'));

    this.hud.heat(this.heat); this.hud.stance('STAND');
    this.hud.location(null, `MARLOW · MAIN STREET · ${this.cond.label}`);
    this.refreshBody();
    if (settings.exploreMusic) playMusic(EXPLORE_TRACKS, { volume: 0.45, fade: 6000 }); else stopMusic(2000);
    (window as unknown as { __raid?: RaidScene }).__raid = this;   // handy for automated playtests
    this.events.once('shutdown', () => {
      [this.hud, this.xh, this.blood, this.dbg, this.hm].forEach((u) => u.destroy()); this.flashed.remove(); this.loading.remove();
      this.bus.clear(); this.scale.off('resize', this.fit, this); this.lit.destroy();
    });
  }

  // ------------------------------------------------------------------ setup helpers
  private get gun(): Gun { return this.guns[this.gi] ?? this.guns.find(Boolean) ?? UNARMED; }
  private gunId() { return this.guns[this.gi] ? this.gun.def.id : this.guns.find(Boolean) ? this.gun.def.id : null; }
  /** 11.25 m of world vertically on any screen (falls back to the window size if the game hasn't been laid out yet). */
  private zoomFor() { return Math.max(200, this.scale.height || innerHeight) / 1080; }
  private fit() { this.cameras.main.setZoom(this.zoomFor()); this.lit?.resize(); }
  private rebuildSolids() {
    this.solids = this.L.colliders.map((c) => {
      if (c.m === 'glass' && this.windows[c.win!]?.broken) return { r: c.r, m: 'low' as Material, id: c.win };
      return { r: c.r, m: c.m, id: c.tree ? 'tree' : c.win };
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
  /** Solids within `r` metres of a point (cheap culling for sight and light). */
  private near(x: number, y: number, r: number) { return this.solids.filter((s) => s.r[2] > x - r && s.r[0] < x + r && s.r[3] > y - r && s.r[1] < y + r); }
  /** Same, for sight: thin tree trunks stop bullets but don't hide what's behind them. */
  private nearSight(x: number, y: number, r: number) { return this.near(x, y, r).filter((s) => s.id !== 'tree'); }
  private drawStatic() {
    return;
    const g = this.decals, [rx, ry] = [0, 0];
    g.fillStyle(0x4a3a2a, 1).fillRect(rx * PPM - 60, ry * PPM - 12, 120, 24); g.fillStyle(0x6a5a46, 1).fillRect(rx * PPM - 60, ry * PPM - 12, 120, 5);
    for (let i = 0; i < 4; i++) g.fillStyle(0x1d1e20, 1).fillRect(rx * PPM - 50 + i * 30, ry * PPM - 30, 4, 46);
  }

  // ------------------------------------------------------------------ actions
  // ------------------------------------------------------------------ kit
  /** Load each equipped gun from matching ammo in your rig and pockets. */
  private buildGuns() {
    (['primary', 'pistol'] as const).forEach((slot, i) => {
      const s = this.kit.equip[slot];
      if ((s?.uid ?? null) === this.gunUid[i]) return;
      if (this.guns[i]) this.returnRounds(this.guns[i]!);
      this.gunUid[i] = s?.uid ?? null; this.guns[i] = null;
      if (!s) return;
      const base = WEAPONS[item(s.id).gun!], def = withMods(base, Object.values(s.mods ?? {}).filter(Boolean).map((m) => item(m!).attach!.mods));
      const ammo = AMMO_FOR[def.caliber], have = kitCount(this.kit, ammo, QUICK);
      const { gun, used } = Gun.fromRounds(def, have); kitTake(this.kit, ammo, used, QUICK); this.guns[i] = gun;
    });
  }
  /** Rounds left in a gun go back into your kit as loose ammo. */
  private returnRounds(g: Gun) {
    const n = g.totalRounds(); if (n > 0 && g !== UNARMED) kitAdd(this.kit, mk(AMMO_FOR[g.def.caliber], n));
  }
  private medCounts(boxes = QUICK) { return Object.fromEntries(MEDS.map((m) => [m.id, kitCount(this.kit, m.id, boxes)])) as Record<MedId, number>; }
  private nades_(k: NadeKind, boxes = QUICK) { return kitCount(this.kit, k, boxes); }
  /** Something moved in the inventory: rebuild guns and the sprite, pick up loose ammo into mags. */
  private kitChanged() {
    const before = this.gunId(); this.buildGuns();
    if (!this.guns[this.gi]) this.gi = this.guns[0] ? 0 : 1;
    for (const g of this.guns) if (g) { const id = AMMO_FOR[g.def.caliber], n = kitCount(this.kit, id, QUICK); if (n) { const left = g.topUp(n); kitTake(this.kit, id, n - left, QUICK); } }
    void before; this.updateSprite(); this.hudDirty = true;
  }
  private setupLoot() {
    for (const [i, l] of LOOT_SPOTS.entries()) this.loots.push({ name: l.name, kind: 'container', items: [], x: l.x, y: l.y, kind2: l.kind, seed: (Date.now() + i * 7919) & 0xffffff });
    for (const c of this.L.colliders as { r: Rect; m: string; vehicle?: number; dumpster?: number }[]) {
      if (c.vehicle || c.dumpster) { const x = (c.r[0] + c.r[2]) / 2, y = (c.r[1] + c.r[3]) / 2; this.loots.push({ name: c.vehicle ? 'Car trunk' : 'Dumpster', kind: 'container', items: [], x, y, kind2: c.vehicle ? 'trunk' : 'dumpster', seed: (Date.now() + x * 131 + y) & 0xffffff }); }
    }
  }
  private nearLoot() {
    let best: (typeof this.loots)[number] | null = null, bd = 1.6;
    for (const l of this.loots) { const reach = l.kind2 === 'trunk' || l.kind2 === 'dumpster' ? 3.0 : 1.6, d = Math.hypot(this.x - l.x, this.y - l.y); if (d < reach && d < bd + (reach - 1.6)) { bd = d; best = l; } }
    return best;
  }
  private openLoot(l: (typeof this.loots)[number]) {
    if (!l.opened && l.kind2 && l.kind !== 'body') { l.items = rollLoot(l.kind2, l.seed!); while (l.items.length < 10) l.items.push(null); l.opened = true; }
    this.looting = l; this.searchT = l.kind === 'body' && !l.searched ? 0 : -1;
    this.hm.show('inv'); if (this.searchT < 0) sfxReload('mode');
  }
  /** A dead soldier becomes a body you can search (their weapon, gear and pockets). */
  private addBody(f: Foe) {
    const items: (Stack | null)[] = [...f.kit.items]; while (items.length < 8) items.push(null);
    this.loots.push({ name: 'Coalition rifleman', kind: 'body', items, equip: { ...f.kit.equip }, x: f.a.x, y: f.a.y });
  }
  private closeLoot() { this.looting = null; this.searchT = -1; }
  /** The pile at your feet (made on demand when you drop something). */
  private groundPile() {
    let g = this.loots.find((l) => l.kind === 'ground' && Math.hypot(l.x - this.x, l.y - this.y) < 1);
    if (!g) { g = { name: 'Ground', kind: 'ground', items: [], x: this.x, y: this.y }; this.loots.push(g); this.decals.fillStyle(0x4a4236, 1).fillRoundedRect(this.x * PPM - 14, this.y * PPM - 10, 28, 20, 5); }
    return g;
  }

  private bur = 0;
  private say(t: string) { this.note = t; this.noteT = 2.5; this.hudDirty = true; }
  private setStance(s: Stance) {
    if (s === this.stance) return;
    this.stanceT = s === 'prone' || this.stance === 'prone' ? 0.8 : 0.25;
    this.stance = s; this.hud.stance(s === 'stand' ? 'STAND' : s === 'crouch' ? 'CROUCH' : 'PRONE'); this.updateSprite();
  }
  private swapTo(i: number) {
    if (i === this.gi || this.swapT > 0) return;
    if (!this.guns[i]) return this.say(i === 1 ? 'No sidearm' : 'No primary');
    this.cancelMed(); this.gi = i; this.swapT = i === 1 ? 0.45 : 0.7; sfxReload('mode'); this.updateSprite(); this.hudDirty = true;
  }
  private updateSprite() { composeSheets(this, 'pl', layersFor('op', this.kit.equip, this.gunId())); }
  private doorMid(d: Door): Pt { return [d.hx + Math.cos(d.closed) * d.len / 2, d.hy + Math.sin(d.closed) * d.len / 2]; }
  private interact() {
    let best: Door | null = null, bd = 1.4;
    const lt0 = this.nearLoot(); if (lt0 && Math.hypot(this.x - lt0.x, this.y - lt0.y) < 1.0) return this.openLoot(lt0);
    for (const d of this.doors) { const [mx, my] = this.doorMid(d), dd = Math.hypot(this.x - mx, this.y - my); if (dd < bd) { bd = dd; best = d; } }
    if (best) {
      const isOpen = Math.abs(wrapAngle(best.target - best.closed)) > 0.1;
      best.target = isOpen ? best.closed : best.open; sfxDoor(!isOpen); this.doorT = 0.45; this.bus.emit('door', { id: best.id, open: !isOpen });
      this.enemiesHear(best.hx, best.hy, 6, 'step'); return;
    }
    const lt = this.nearLoot(); if (lt) this.openLoot(lt);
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
    return { ads: this.ads, speed: Math.hypot(this.vx, this.vy), running: this.elapsed - this.lastRun < 0.05, stance: this.stance, armHurt: armsHurt(this.body) || felt(this.body) > 0.6 };
  }
  /** Where your eyes and muzzle are, including the lean (never pushed through a wall). */
  private viewOrigin(): [number, number] {
    if (Math.abs(this.lean) < 0.01) return [this.x, this.y];
    const want = this.lean * 0.45, a = this.facing + (want > 0 ? Math.PI / 2 : -Math.PI / 2);
    const tr = traceShot(this.near(this.x, this.y, 2).filter((s) => s.m !== 'low' && s.m !== 'glass'), [], this.x, this.y, a, Math.abs(want), 0);
    const d = Math.max(0, Math.min(Math.abs(want), tr.end - 0.2));
    return [this.x + Math.cos(a) * d, this.y + Math.sin(a) * d];
  }

  // ------------------------------------------------------------------ meds
  private useMed(id: MedId) {
    if (this.using?.id === id) return this.cancelMed('Stopped');
    if (kitCount(this.kit, id, QUICK) <= 0) return this.say(`No ${MED[id].name.toLowerCase()} in your rig or pockets`);
    const why = cantUse(this.body, id); if (why) return this.say(why);
    this.using = { id, t: 0 }; sfxMed('rip'); this.hudDirty = true;
  }
  /** A health-menu treatment finished. */
  private procDone(pr: Procedure) {
    kitTake(this.kit, pr.id, 1, ALL); sfxMed('done');
    const msg = treat(this.body, pr.id, pr.zone); if (msg) this.say(msg); this.refreshBody(); this.hudDirty = true;
  }
  private cancelMed(msg?: string) { if (!this.using) return; this.using = null; if (msg) this.say(msg); this.hudDirty = true; }

  // ------------------------------------------------------------------ grenades
  private releaseNade() {
    if (this.gHeld < 0) return;
    const held = this.elapsed - this.gHeld; this.gHeld = -1;
    if (this.nades_(this.nadeSel) <= 0) return;
    const p = this.input.activePointer, [vx0, vy0] = this.viewOrigin(), under = held < 0.25;
    const tx = under ? vx0 + Math.cos(this.facing) * 5 : p.worldX / PPM, ty = under ? vy0 + Math.sin(this.facing) * 5 : p.worldY / PPM;
    this.nades.push(throwNade(this.nadeSel, vx0, vy0, tx, ty, 'player', under || this.stance === 'prone'));
    kitTake(this.kit, this.nadeSel, 1, QUICK); this.throwT = 0.6; this.throwAnim = 0; sfxToss(); this.hudDirty = true;
    if (!this.nades_(this.nadeSel)) { const k = (['frag', 'smoke', 'flash'] as NadeKind[]).find((q) => this.nades_(q) > 0); if (k) this.nadeSel = k; }
  }
  private explode(n: Nade) {
    const dist = Math.hypot(n.x - this.x, n.y - this.y), pan = Phaser.Math.Clamp((n.x - this.x) / 15, -1, 1);
    this.bus.emit('boom', { x: n.x, y: n.y, kind: n.kind });
    if (n.kind === 'smoke') { this.smokes.push({ x: n.x, y: n.y, r: 0, age: 0 }); sfxHiss(dist); return; }
    if (n.kind === 'flash') {
      const [vx0, vy0] = this.viewOrigin(), sh = shielding(this.near(n.x, n.y, 14), [n.x, n.y], [vx0, vy0]);
      let k = 0;
      if (dist < NADE.flash.radius && sh > 0) {
        const look = Math.abs(wrapAngle(Math.atan2(n.y - vy0, n.x - vx0) - this.facing)) < 70 * D2R ? 1 : 0.35;
        k = Math.min(1, (1 - dist / NADE.flash.radius) * 1.6) * look * sh; this.blind = Math.max(this.blind, 5 * k);
      }
      sfxFlash(dist, k);
      for (const f of this.foes) if (f.a.alive) {
        const d = Math.hypot(f.a.x - n.x, f.a.y - n.y);
        if (d < NADE.flash.radius && shielding(this.near(n.x, n.y, 14), [n.x, n.y], [f.a.x, f.a.y]) > 0) {
          const look = Math.abs(wrapAngle(Math.atan2(n.y - f.a.y, n.x - f.a.x) - f.a.facing)) < 70 * D2R ? 1 : 0.4;
          f.blind = Math.max(f.blind, 5 * Math.min(1, (1 - d / NADE.flash.radius) * 1.6) * look);
        }
      }
      for (let i = 0; i < 20; i++) this.particles.push({ x: n.x, y: n.y, vx: (this.rand() - 0.5) * 8, vy: (this.rand() - 0.5) * 8, life: 0.15, max: 0.15, c: 0xffffff, size: 6 });
      this.flash = 0.12; return;
    }
    // frag
    sfxBoom(dist, pan); this.cameras.main.shake(380, Math.min(0.03, 0.25 / (2 + dist)) * settings.shake);
    const near = this.near(n.x, n.y, NADE.frag.radius + 1);
    for (let i = 0; i < 40; i++) { const a = this.rand() * 6.28, s = 2 + this.rand() * 9; this.particles.push({ x: n.x, y: n.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.6, max: 0.6, c: i % 3 ? 0x6a6458 : 0xffc070, size: 6 + this.rand() * 10 }); }
    this.decals.fillStyle(0x1a1816, 0.75).fillCircle(n.x * PPM, n.y * PPM, 0.9 * PPM); this.decals.fillStyle(0x0d0c0b, 0.8).fillCircle(n.x * PPM, n.y * PPM, 0.4 * PPM);
    this.flash = 0.1;
    // you
    const [vx0, vy0] = this.viewOrigin(), sh = shielding(near, [n.x, n.y], [vx0, vy0]) * (this.stance === 'prone' ? 0.6 : 1);
    const dmg = fragDamage(dist) * sh;
    if (dmg > 1) {
      for (let i = 0; i < 3; i++) this.takeHit(dmg / 3, n.by === 'player' ? 'your own grenade' : 'Coalition frag grenade', true);
    }
    for (const f of this.foes) if (f.a.alive) {
      const d = Math.hypot(f.a.x - n.x, f.a.y - n.y), dm = fragDamage(d) * shielding(near, [n.x, n.y], [f.a.x, f.a.y]);
      if (dm > 1) this.hurtFoe(f, dm, f.a.x, f.a.y, Math.atan2(f.a.y - n.y, f.a.x - n.x), true);
    }
    for (const w of this.windows) if (!w.broken && Math.hypot((w.r[0] + w.r[2]) / 2 - n.x, (w.r[1] + w.r[3]) / 2 - n.y) < 6) this.breakWindow(w.id);
  }

  // ------------------------------------------------------------------ shooting
  private fire() {
    const g = this.gun, ctx = this.spreadCtx();
    if (this.swapT > 0 || this.stanceT > 0 || this.elapsed - this.lastRun < 0.3 || this.throwT > 0 || this.gHeld >= 0) return;
    if (this.using) return this.cancelMed('Stopped treatment');
    const offs = g.fire(ctx, this.rand);
    if (offs === null) { sfxClick(); this.say('Empty · R to reload'); return; }
    if (!offs.length) return;
    this.shots++; this.hudDirty = true; this.lastShot = this.elapsed;
    const [vx0, vy0] = this.viewOrigin(), d = g.def;
    const mx = vx0 + Math.cos(this.facing) * 0.75, my = vy0 + Math.sin(this.facing) * 0.75;
    sfxGun({ power: d.damage > 60 ? 1.4 : d.damage > 40 ? 1.15 : d.pellets > 1 ? 1.3 : d.damage > 30 ? 1 : 0.7, suppressed: d.suppressed, shotgun: d.pellets > 1 });
    this.bus.emit('shot', { x: mx, y: my, loud: d.loud, by: 'player', gun: d.id });
    this.kick = d.kick; this.flash = d.suppressed ? 0.03 : 0.06; this.roll += (this.rand() - 0.5) * d.kick * 0.012;
    this.cameras.main.shake(70, d.shake * settings.shake * (1 - 0.4 * this.ads));
    if (this.shots % 15 === 0) { this.heat = Math.min(5, this.heat + 1); this.hud.heat(this.heat); }
    const targets: Target[] = this.foes.filter((f) => f.a.alive).map((f) => ({ id: f.a.id, x: f.a.x, y: f.a.y, r: 0.28, lowCover: f.a.stance === 'crouch' }));
    const solids = this.near(mx, my, 120);
    for (const off of offs) {
      const a = this.facing + off, tr = traceShot(solids, targets, mx, my, a, 120, d.pen);
      this.tracers.push({ x0: mx, y0: my, x1: mx + Math.cos(a) * tr.end, y1: my + Math.sin(a) * tr.end, t: 0.05, c: 0xffe6a0 });
      for (const ev of tr.events) this.impact(ev.x, ev.y, ev.m, ev.through, a, ev.id);
      if (tr.hit) {
        const f = this.foes.find((q) => q.a.id === tr.hit!.target.id)!;
        this.hitsDone++; this.hurtFoe(f, tr.hit.energy * d.damage * g.falloff(tr.hit.t), mx + Math.cos(a) * tr.hit.t, my + Math.sin(a) * tr.hit.t, a, false, d.pen);
      } else if (!tr.events.length || tr.events[tr.events.length - 1].through) this.impact(mx + Math.cos(a) * tr.end, my + Math.sin(a) * tr.end, 'ground', false, a);
      // near misses rattle them
      for (const f of this.foes) if (f.a.alive && f.a.id !== tr.hit?.target.id) {
        const t = (f.a.x - mx) * Math.cos(a) + (f.a.y - my) * Math.sin(a);
        if (t > 0 && t < tr.end && Math.abs(-(f.a.x - mx) * Math.sin(a) + (f.a.y - my) * Math.cos(a)) < 1.5) { hear(f.a, this.squadOf(f.a), mx, my, 'shot', this.aiWorld()); f.supp = 1.8; f.a.cool = Math.max(f.a.cool, 0.4); }
      }
    }
    // brass (or a red shell after the pump) flies out to the right and lands
    const ea = this.facing + 1.6 + (this.rand() - 0.5) * 0.6, es = 2.2 + this.rand() * 1.6;
    this.casings.push({ x: this.x + Math.cos(this.facing) * 0.3, y: this.y + Math.sin(this.facing) * 0.3, vx: Math.cos(ea) * es, vy: Math.sin(ea) * es, t: 0.35, c: d.pellets > 1 ? 0x9a2a20 : 0xc4a048, delay: d.pellets > 1 ? 0.3 : 0 });
    this.startCombat();
  }
  private hurtFoe(f: Foe, dmg: number, hx: number, hy: number, a: number, blast: boolean, pen = 0.7) {
    const r = this.rand(), zone = r < 0.07 ? 'head' : r < 0.5 ? 'thorax' : r < 0.62 ? 'stomach' : 'limb';
    let dealt = blast ? dmg : dmg * (zone === 'head' ? 3 : zone === 'limb' ? 0.65 : 1);
    const fcls = f.kit.equip.armor ? item(f.kit.equip.armor.id).armor!.cls : 0, hcls = f.kit.equip.helmet ? item(f.kit.equip.helmet.id).armor!.cls : 0;
    if (!blast && zone === 'thorax' && this.rand() < PLATE[fcls] * (pen < 0.8 ? 1 : 0.45)) dealt = 6;   // their plate
    if (!blast && zone === 'head' && this.rand() < PLATE[hcls] * 0.7) dealt *= 0.15;                      // their helmet
    f.a.hp -= dealt; f.a.aware = Math.max(f.a.aware, 1);
    f.flinch = 0.22; f.a.cool = Math.max(f.a.cool, 0.3);                         // knocked off aim for a moment
    const kb = Math.min(0.35, dealt / 120); [f.a.x, f.a.y] = this.collide(f.a.x + Math.cos(a) * kb, f.a.y + Math.sin(a) * kb, 0.24);
    if (f.a.state !== 'combat') hear(f.a, this.squadOf(f.a), this.x, this.y, 'shot', this.aiWorld());
    sfxFlesh(); this.bleedFx(hx, hy, a, dealt > 10 ? 10 : 3);
    if (f.a.hp <= 0 && f.a.alive) {
      f.a.alive = false; f.a.state = 'dead'; this.kills++; this.heat = Math.min(5, this.heat + 1); this.hud.heat(this.heat);
      f.dead = true; this.addBody(f);
      f.s.kill(`${f.key}_dead`, f.a.x + Math.cos(a) * 0.3, f.a.y + Math.sin(a) * 0.3, a + Math.PI);
      this.decals.fillStyle(0x4a0f0c, 0.85).fillEllipse(f.a.x * PPM + 14, f.a.y * PPM + 8, 70, 46);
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
    const w = this.windows[id]; if (w.broken) return; w.broken = true; this.rebuildSolids();
    const [x0, y0, x1, y1] = w.r, horiz = x1 - x0 > y1 - y0;
    sfxGlass(Math.hypot((x0 + x1) / 2 - this.x, (y0 + y1) / 2 - this.y));
    this.bus.emit('glass', { id, x: (x0 + x1) / 2, y: (y0 + y1) / 2 });
    const g = this.decals; g.fillStyle(0x2a2e30, 1).fillRect(x0 * PPM + (horiz ? 0 : 5), y0 * PPM + (horiz ? 5 : 0), (x1 - x0) * PPM - (horiz ? 0 : 10), (y1 - y0) * PPM - (horiz ? 10 : 0));
    for (let i = 0; i < 70; i++) {
      const side = this.rand() < 0.6 ? 1 : -1, off = side * (0.2 + this.rand() * 1.2);
      const sx = horiz ? x0 + this.rand() * (x1 - x0) : (x0 + x1) / 2 + off, sy = horiz ? (y0 + y1) / 2 + off : y0 + this.rand() * (y1 - y0), s = 2 + this.rand() * 4;
      g.fillStyle(this.rand() < 0.7 ? 0xc6dce2 : 0x8aa6b0, 0.9).fillTriangle(sx * PPM, sy * PPM, sx * PPM + s, sy * PPM + 1, sx * PPM + 1, sy * PPM + s);
    }
    for (let i = 0; i < 14; i++) this.particles.push({ x: x0 + this.rand() * (x1 - x0), y: y0 + this.rand() * (y1 - y0), vx: (this.rand() - 0.5) * 2, vy: (this.rand() - 0.3) * 3, life: 0.5, max: 0.5, c: 0xd8eef2, size: 3 });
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
  private squadOf(a: Agent) { return this.squads.find((s) => s.id === a.squad)!; }
  private aiWorld(): AIWorld { return { nav: this.nav, solids: this.solids, time: this.elapsed, rand: this.rand }; }
  private enemiesHear(x: number, y: number, radius: number, kind: 'shot' | 'step' | 'glass' | 'boom') {
    const w = this.aiWorld();
    for (const f of this.foes) if (f.a.alive && Math.hypot(f.a.x - x, f.a.y - y) < radius) hear(f.a, this.squadOf(f.a), x, y, kind, w);
  }

  // ------------------------------------------------------------------ damage to you
  private takeHit(dmg: number, by: string, blast = false) {
    const zone = hitZone(this.rand());
    this.hitFlash = Math.min(0.8, this.hitFlash + 0.55); this.cameras.main.shake(140, 0.006 * settings.shake);
    sfxFlesh(); this.cancelMed('Treatment interrupted'); this.hm.interrupt(); this.flinchT = 0.2; this.roll -= 0.12;
    const ac = this.kit.equip.armor ? item(this.kit.equip.armor.id).armor!.cls : 0, hc = this.kit.equip.helmet ? item(this.kit.equip.helmet.id).armor!.cls : 0;
    if (!blast && zone === 'thorax' && this.rand() < PLATE[ac]) { damage(this.body, 'thorax', 4, this.rand, { bleed: 0 }); this.say('Plate took it'); }
    else if (!blast && zone === 'head' && this.rand() < PLATE[hc] * 0.7) { damage(this.body, 'head', dmg * 0.15, this.rand, { bleed: 0 }); this.say('Helmet took it'); }
    else damage(this.body, zone, dmg, this.rand, { bleed: blast ? 0.8 : 0.65 });
    this.killedBy = by; this.refreshBody(); this.hud.blood(this.body.blood);
    if (this.body.dead) this.end('kia', by);
  }
  private refreshBody() {
    const b = this.body, z: Partial<Record<Zone, ZoneState>> = {};
    for (const k of ZONES) { const f = b.hp[k] / ZONE_HP[k]; z[k] = f <= 0 ? 'black' : f < 0.35 ? 'crit' : f < 0.8 ? 'hurt' : 'ok'; }
    const st: [string, string][] = [];
    for (const bl of b.bleeds) st.push([`${bl.heavy ? 'Heavy' : 'Light'} bleed · ${NAMES[bl.zone]}`, bl.heavy ? '#E0483E' : '#E8772E']);
    for (const f of b.fractures) st.push([`Fracture · ${NAMES[f]}`, '#E8772E']);
    if (b.painkiller > 0) st.push([`Painkillers · ${Math.ceil(b.painkiller)} s`, 'rgba(236,234,228,.58)']);
    else if (b.pain > 0.45) st.push(['In pain', '#E8772E']);
    this.hud.body(z, st.slice(0, 4));
  }
  private hurtLevel() {
    const b = this.body, tot = ZONES.reduce((s, k) => s + b.hp[k] / ZONE_HP[k], 0) / 7;
    return Math.min(1, (1 - tot) * 1.2 + b.bleeds.reduce((s, x) => s + (x.heavy ? 0.2 : 0.06), 0) + felt(b) * 0.25 + Math.max(0, 60 - b.blood) / 60 * 0.6);
  }

  private end(outcome: RaidResult['outcome'], killedBy?: string) {
    if (this.over) return; this.over = true; stopMusic(1500); this.xh.set(0, 0, 0, false, false); this.hm.toggle(false);
    for (const g of this.guns) if (g) this.returnRounds(g);
    this.guns = [null, null];
    const zone = this.L.zones.find((z) => z.name && inRect(this.x, this.y, z.rect)) ?? this.L.zones.find((z) => inRect(this.x, this.y, z.rect));
    this.onEnd({ outcome, place: zone?.name || zone?.area.replace('MARLOW · ', '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) || 'Main Street',
      time: RAID_SECONDS - Math.max(0, this.left), shots: this.shots, hits: this.hitsDone, kills: this.kills, killedBy, kit: this.kit, extract: outcome === 'extracted' ? this.lastExtract : undefined });
  }

  // ------------------------------------------------------------------ the frame
  update(_: number, deltaMs: number) {
    if (this.over) return;
    const p = this.input.activePointer; p.updateWorldPoint(this.cameras.main);
    if (this.paused) { this.xh.set(p.x, p.y, 0, false, false); return; }
    const dt = Math.min(0.05, deltaMs / 1000), k = this.keys, L = this.L, cam = this.cameras.main, b = this.body;
    this.elapsed += dt; this.left -= dt; this.hud.clock(this.left); if (this.left <= 0) return this.end('mia');
    this.stanceT = Math.max(0, this.stanceT - dt); this.swapT = Math.max(0, this.swapT - dt); this.throwT = Math.max(0, this.throwT - dt);

    // --- input → intent
    let ix = (k.D.isDown ? 1 : 0) - (k.A.isDown ? 1 : 0), iy = (k.S.isDown ? 1 : 0) - (k.W.isDown ? 1 : 0);
    const menu = this.hm.open, adsWanted = (settings.adsToggle ? this.adsToggled : p.rightButtonDown()) && this.gHeld < 0 && !menu;
    if (menu && this.hm.holding) { ix = 0; iy = 0; }
    const il = Math.hypot(ix, iy); if (il) { ix /= il; iy /= il; }
    const legs = legsHurt(b), pain = felt(b);
    if (k.SHIFT.isDown && il > 0 && this.stance === 'crouch') this.setStance('stand');   // sprinting stands you up
    const running = k.SHIFT.isDown && il > 0 && this.stance === 'stand' && this.stam > 0.05 && !legs && !adsWanted && !this.using && !menu;
    if (k.SHIFT.isDown && il > 0 && legs && this.noteT <= 0) this.say('Leg injured · can\'t run');
    if (running) this.lastRun = this.elapsed;
    this.ads += ((adsWanted && !running && this.swapT <= 0 ? 1 : 0) - this.ads) * Math.min(1, (dt / this.gun.def.adsTime) * 2.2);
    const leanWant = settings.leanToggle ? this.leanDir : (k.E.isDown ? 1 : 0) - (k.Q.isDown ? 1 : 0);
    if (running) this.leanDir = 0;
    this.lean += ((running ? 0 : leanWant) - this.lean) * Math.min(1, dt * 8);

    // --- movement with weight: speed up and slow down over time, never instant
    const base = this.stance === 'prone' ? 0.45 : this.stance === 'crouch' ? 0.9 : running ? 4.3 : 1.55;
    const maxV = base * this.gun.def.speed * (1 - 0.45 * this.ads) * (legs ? 0.8 : 1) * (1 - 0.12 * pain) * (this.stanceT > 0 ? 0.3 : 1) * (this.using || menu ? 0.5 : 1) * (1 - 0.3 * Math.min(1, this.bur));
    const accel = il ? (running ? 4.5 : 6) : 9;
    this.vx += (ix * maxV - this.vx) * Math.min(1, dt * accel); this.vy += (iy * maxV - this.vy) * Math.min(1, dt * accel);
    this.stam = Phaser.Math.Clamp(this.stam + (running ? -0.11 * (1 + this.bur) : 0.07 * (1 - pain * 0.5) * (b.blood < 50 ? 0.6 : 1)) * dt, 0, 1); this.hud.stamina(this.stam);
    const ox = this.x, oy = this.y;
    [this.x, this.y] = this.collide(this.x + this.vx * dt, this.y + this.vy * dt, this.stance === 'prone' ? 0.3 : 0.24);
    const moved = Math.hypot(this.x - ox, this.y - oy), speed = moved / dt;
    this.stepAcc += moved;
    const stride = running ? 1.35 : this.stance === 'prone' ? 0.9 : this.stance === 'crouch' ? 0.6 : 0.8;
    const surf = L.surfaces.find((s) => inRect(this.x, this.y, s.r))?.s ?? 'concrete';
    if (this.stepAcc >= stride) {
      this.stepAcc = 0;
      if (this.stance !== 'prone') sfxStep(surf, running);
      if (running) cam.shake(110, 0.0028 * settings.shake);
      this.bus.emit('step', { x: this.x, y: this.y, surface: surf, run: running });
    }

    // --- aim: the body turns toward the cursor at a limited rate (heavier guns turn slower)
    if (!menu) this.aim = Math.atan2(p.worldY / PPM - this.y, p.worldX / PPM - this.x);
    const turn = 520 * D2R * this.gun.def.turn * (1 - 0.35 * this.ads) * (this.stance === 'prone' ? 0.45 : 1) * dt;
    this.facing += Phaser.Math.Clamp(wrapAngle(this.aim - this.facing), -turn, turn);
    const sway = (this.stam < 0.3 ? 2 : 1) * (armsHurt(b) ? 1.25 : 1) * (1 + pain * 0.8) * (1 - 0.6 * this.ads) * 0.006;
    this.facing += Math.sin(this.elapsed * 1.3) * sway * dt * 6;
    this.kick = Math.max(0, this.kick - dt * 60);
    const [vx0, vy0] = this.viewOrigin();
    const bob = speed > 0.2 && this.stance !== 'prone' ? Math.sin(this.elapsed * (running ? 11 : 7)) * (running ? 2 : 0.8) : 0;
    this.roll *= Math.max(0, 1 - dt * 9); this.flinchT -= dt; this.throwAnim += dt; this.doorT -= dt;
    // which upper-body frame: hit > throw > meds > reload > door > idle
    let up: UpperFrame = 'idle';
    const gr = this.gun;
    if (this.flinchT > 0) up = 'flinch';
    else if (this.gHeld >= 0) up = 'th1';
    else if (this.throwAnim < 0.12) up = 'th2';
    else if (this.throwAnim < 0.45) up = 'th3';
    else if (this.using || (menu && this.hm.holding) || this.searchT >= 0) up = Math.floor(this.elapsed * 2.5) % 2 ? 'med1' : 'med2';
    else if (gr.reloading) up = reloadFrame(gr.def.perShell ? (gr.shellTimer / gr.def.perShell) : 1 - gr.reloadLeft / this.reloadTotal, !!gr.def.perShell);
    else if (this.doorT > 0) up = 'door';
    this.rig.update({ x: vx0, y: vy0, facing: this.facing, vx: this.vx, vy: this.vy, stance: this.stance, running, upper: up, kick: this.kick,
      roll: this.lean * 0.12 + this.roll, bob }, dt);
    // a mag hits the floor partway through a reload
    if (gr.reloading && !this.magDropped && 1 - gr.reloadLeft / this.reloadTotal > 0.3) {
      this.magDropped = true; const ma = this.facing - 0.9;
      this.decals.fillStyle(0x2a2a28, 1).fillRect((this.x + Math.cos(ma) * 0.45) * PPM - 6, (this.y + Math.sin(ma) * 0.45) * PPM - 3, 14, 6);
      sfxClunk(0, 0);
    }

    // --- shooting
    this.trigger = p.leftButtonDown() && !menu;
    const g = this.gun;
    if (this.trigger && (g.mode === 'AUTO' || !this.triggerWas)) this.fire();
    this.triggerWas = this.trigger;
    const wasReloading = g.reloading, rounds = g.loaded.rounds, shellT = g.shellTimer;
    g.update(dt, this.trigger);
    if (wasReloading !== g.reloading || rounds !== g.loaded.rounds) this.hudDirty = true;
    if (wasReloading && !g.reloading && !g.def.perShell) { this.kick = 4; this.roll += 0.05; cam.shake(60, 0.0012 * settings.shake); sfxReload('mode'); }   // the slap that seats the mag
    this.hm.update(dt);
    // looting: walk away and the loot side closes; bodies take a moment to go through
    this.bur = burden(this.kit);
    if (this.looting) {
      if (Math.hypot(this.x - this.looting.x, this.y - this.looting.y) > (this.looting.kind2 === 'trunk' || this.looting.kind2 === 'dumpster' ? 3.6 : 2.2)) this.closeLoot();
      else if (this.searchT >= 0) {
        if (Math.hypot(this.vx, this.vy) > 0.6) this.searchT = 0;
        else { this.searchT += dt; if (this.searchT >= 1.4) { this.looting.searched = true; this.searchT = -1; sfxReload('mag'); } }
      }
    }
    // sprinting into a closed door bangs it open (loud)
    if (running) for (const d of this.doors) {
      const [mx, my] = this.doorMid(d), dd = Math.hypot(this.x - mx, this.y - my);
      if (dd < 0.9 && Math.abs(wrapAngle(d.target - d.closed)) < 0.1 && Math.abs(wrapAngle(Math.atan2(my - this.y, mx - this.x) - Math.atan2(this.vy, this.vx))) < 0.9) {
        d.target = d.open; d.ang += (d.open - d.closed) * 0.35; sfxDoor(true); sfxImpact('door', 0); cam.shake(90, 0.003 * settings.shake); this.doorT = 0.3;
        this.enemiesHear(d.hx, d.hy, 12, 'step');
      }
    }
    if (g.def.perShell && shellT > 0 && g.shellTimer > shellT) sfxReload('shell');

    // --- meds in progress
    if (this.using) {
      if (running) this.cancelMed('Stopped treatment');
      else {
        this.using.t += dt; this.hudDirty = true;
        if (this.using.t >= MED[this.using.id].time) {
          const id = this.using.id; this.using = null; kitTake(this.kit, id, 1, QUICK); sfxMed('done');
          const msg = applyMed(b, id); if (msg) this.say(msg); this.refreshBody();
        }
      }
    }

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

    // --- roofs / awnings / tree crowns fade, location callouts
    const roofIn = this.roofs.findIndex((r) => inRect(this.x, this.y, r.inside));
    this.roofs.forEach((r, i) => r.img.setAlpha(Phaser.Math.Linear(r.img.alpha, i === roofIn ? 0 : 1, Math.min(1, dt * 5))));
    for (const a of this.awnings) a.img.setAlpha(Phaser.Math.Linear(a.img.alpha, inRect(this.x, this.y, a.under) ? 0.2 : 1, Math.min(1, dt * 5)));
    for (const c of this.canopies) { const d = Math.hypot(this.x - c.x, this.y - c.y); c.img.setAlpha(Phaser.Math.Linear(c.img.alpha, d < c.r ? 0.28 : 0.95, Math.min(1, dt * 4))); }
    const zone = L.zones.find((z) => z.name && inRect(this.x, this.y, z.rect)) ?? L.zones.find((z) => inRect(this.x, this.y, z.rect));
    if (zone) this.hud.location(zone.name, zone.area);

    // --- grenades and smoke
    for (const n of this.nades) {
      const bounced = n.bounced, live = stepNade(n, this.near(n.x, n.y, 3), dt);
      if (n.bounced > bounced && n.z < 0.2 && n.fuse > 0.2) sfxClunk(Math.hypot(n.x - this.x, n.y - this.y), Phaser.Math.Clamp((n.x - this.x) / 15, -1, 1));
      if (live) this.explode(n);
    }
    this.nades = this.nades.filter((n) => n.fuse > 0);
    for (const s of this.smokes) s.age += dt;
    this.smokes = this.smokes.filter((s) => s.age < NADE.smoke.life);

    // --- what you can see (a soft cone like the concept boards; outside it depends on light and weather)
    this.drawLight(vx0, vy0);

    // --- enemies
    this.updateFoes(dt, vx0, vy0);
    if (this.over) return;

    // --- injuries: bleeding, pain, heartbeat, blood at the edges
    tickBody(b, dt);
    if (b.bleeds.length && this.rand() < dt * (b.bleeds.some((x) => x.heavy) ? 4 : 1.5))
      this.decals.fillStyle(0x5a120e, 0.7).fillCircle((this.x + (this.rand() - 0.5) * 0.3) * PPM, (this.y + (this.rand() - 0.5) * 0.3) * PPM, 2 + this.rand() * 5);
    if (Math.floor(this.elapsed * 2) !== Math.floor((this.elapsed - dt) * 2)) { this.refreshBody(); this.hud.blood(b.blood); }
    if (b.dead) return this.end('kia', b.blood <= 0 ? 'blood loss' : this.killedBy);
    const hurt = this.hurtLevel(); this.hitFlash = Math.max(0, this.hitFlash - dt * 1.2);
    this.beatT -= dt; let beat = false;
    if (hurt > 0.35 && this.beatT <= 0) { this.beatT = 1.25 - hurt * 0.55; sfxHeartbeat(Math.min(1, hurt)); beat = true; }
    this.blood.update(hurt * 0.85, this.hitFlash, dt, beat);
    this.blind = Math.max(0, this.blind - dt); this.flashed.style.opacity = String(Math.min(1, this.blind / 2.5));

    // --- extraction: nearest exit is shown; stand in it for 8 s
    const ex = L.extracts.map((e) => ({ e, d: Math.hypot(Math.max(e.r[0] - this.x, 0, this.x - e.r[2]), Math.max(e.r[1] - this.y, 0, this.y - e.r[3])) })).sort((a, c) => a.d - c.d)[0];
    if (ex.d === 0) {
      this.extractT += dt; this.hud.objective(true, ex.e.name, (8 - this.extractT).toFixed(1), this.extractT / 8);
      if (this.extractT >= 8) { this.lastExtract = ex.e.name; return this.end('extracted'); }
    } else { this.extractT = 0; this.hud.objective(ex.d < 30, ex.e.name, `${Math.round(ex.d)} m`, 0); }

    // --- effects + crosshair (the ADS lines close in as you steady)
    this.drawEffects(dt, vx0, vy0);
    const sc = this.spreadCtx(), now = g.spread(sc), best = g.spread({ ...sc, ads: 1, speed: 0, running: false }) - g.bloom * 0.55;
    this.xh.set(p.x, p.y, (now - best) / Math.max(0.15, best * 2.5), this.ads > 0.6, !this.hm.open);
    // --- HUD
    if (this.noteT > 0) { this.noteT -= dt; if (this.noteT <= 0) { this.note = ''; this.hudDirty = true; } }
    if (this.hudDirty) {
      this.hudDirty = false;
      const gd = g.def, note = this.using ? `${MED[this.using.id].name}…` : g.reloading ? (gd.perShell ? 'Loading shells…' : 'Reloading…') : this.swapT > 0 ? 'Switching…' : this.note;
      const mags = gd.perShell ? [{ f: g.loaded.rounds / gd.mag, est: false }] : [{ f: g.loaded.rounds / gd.mag, est: g.loaded.est }, ...g.mags.map((m) => ({ f: m.rounds / gd.mag, est: m.est }))];
      this.hud.weapon(gd.id, gd.name, gd.modes, g.mode, mags, 0, note, gd.perShell ? g.spareShells : undefined);
      const mc = this.medCounts(ALL), qc = this.medCounts(QUICK);
      this.hud.meds(MEDS.map((m) => ({ key: m.key, name: m.name, n: m.key ? qc[m.id] : mc[m.id] })), this.using ? { key: MED[this.using.id].key, k: this.using.t / MED[this.using.id].time } : null);
      this.hud.nades((['frag', 'smoke', 'flash'] as NadeKind[]).map((q) => ({ name: NADE[q].name.toUpperCase(), n: this.nades_(q), sel: q === this.nadeSel })));
    }
    this.hud.heading(this.facing / D2R + 90);
    if (this.dbg.on) this.dbg.set({ fps: Math.round(this.game.loop.actualFps), pos: `${this.x.toFixed(1)}, ${this.y.toFixed(1)} m`, speed: `${speed.toFixed(2)} m/s`, stance: this.stance,
      spread: `${g.spread(sc).toFixed(2)}°`, light: this.cond.label, enemies: this.foes.map((f) => `${f.a.id} ${f.a.alive ? f.a.state : 'dead'} aware=${f.a.aware.toFixed(2)}`).join(' | ') });
    this.drawDebug();
  }

  private collide(nx: number, ny: number, r: number): [number, number] {
    for (const [x0, y0, x1, y1] of this.moveSolids) {
      if (nx < x0 - r || nx > x1 + r || ny < y0 - r || ny > y1 + r) continue;
      const cx = Phaser.Math.Clamp(nx, x0, x1), cy = Phaser.Math.Clamp(ny, y0, y1), dx = nx - cx, dy = ny - cy, d = Math.hypot(dx, dy);
      if (d < r) {
        if (d > 1e-4) { nx = cx + (dx / d) * r; ny = cy + (dy / d) * r; }
        else { const c: [number, number][] = [[x0 - r, ny], [x1 + r, ny], [nx, y0 - r], [nx, y1 + r]]; [nx, ny] = c.sort((a, b) => Math.hypot(a[0] - nx, a[1] - ny) - Math.hypot(b[0] - nx, b[1] - ny))[0]; }
      }
    }
    return [Phaser.Math.Clamp(nx, r, this.L.w - r), Phaser.Math.Clamp(ny, r, this.L.h - r)];
  }

  // ------------------------------------------------------------------ enemies
  private updateFoes(dt: number, vx0: number, vy0: number) {
    const w = this.aiWorld(), moving = Math.hypot(this.vx, this.vy) > 0.3;
    for (const sq of this.squads) {
      const mates = this.foes.filter((f) => f.a.squad === sq.id).map((f) => f.a);
      for (const f of this.foes.filter((q) => q.a.squad === sq.id)) {
        const a = f.a;
        // you can see them if they're in your view (drawn above roofs if they're inside a building you're looking into)
        const visible = pointInPoly(a.x, a.y, this.poly) || pointInPoly(a.x, a.y, this.circ);
        f.vis += ((visible ? 1 : 0) - f.vis) * Math.min(1, dt * 10);
        const inB = this.roofs.findIndex((r) => inRect(a.x, a.y, r.inside));
        f.s.setAlpha(f.vis).setDepth(inB >= 0 && visible && !inRect(this.x, this.y, this.roofs[inB].inside) ? 21 : 10);
        if (!a.alive) continue;
        f.blind = Math.max(0, f.blind - dt); f.supp -= dt;
        // what they sense
        const dx = vx0 - a.x, dy = vy0 - a.y, dist = Math.hypot(dx, dy), ang = Math.atan2(dy, dx);
        let sees = false, gain = 0;
        if (dist < 70 && f.blind <= 0) {
          const inView = Math.abs(wrapAngle(ang - a.facing)) < (a.state === 'combat' ? 1.6 : 1.15) || dist < 2.5;
          if (inView && clearSight(this.nearSight((a.x + vx0) / 2, (a.y + vy0) / 2, dist / 2 + 1), a.x, a.y, vx0, vy0) && !smokeBlocks(this.smokes, [a.x, a.y], [vx0, vy0])) {
            const lit = this.torch && this.cond.torch > 0, inBeam = lit && Math.abs(wrapAngle(Math.atan2(a.y - this.y, a.x - this.x) - this.facing)) < 20 * D2R && dist < 30;
            const seesLight = lit && Math.abs(wrapAngle(ang - a.facing)) < 1.0;
            const spot = inBeam ? 1.6 : seesLight ? Math.max(this.cond.enemySpot, 0.9) : this.cond.enemySpot;
            const stanceK = this.stance === 'prone' ? 0.35 : this.stance === 'crouch' ? 0.65 : 1;
            // Roughly what you could see on your own screen; past ~25 m they need a reason (you firing, sprinting or using a light)
            const loud = this.elapsed - this.lastShot < 1.5 || this.elapsed - this.lastRun < 0.3 || inBeam || seesLight;
            const distK = dist < 6 ? 2.6 : dist < 14 ? 1.5 : dist < 22 ? 0.75 : dist < 32 ? (loud ? 0.45 : 0.12) : loud ? 0.25 : 0;
            const range = Math.max(this.cond.range, inBeam || seesLight ? 40 : 0, this.light === 'night' ? 10 : 0);
            if (dist < range * 1.1 && distK > 0) { sees = true; gain = 0.75 * stanceK * (moving ? 1.3 : 0.75) * spot * distK * (this.elapsed - this.lastShot < 0.5 ? 1.8 : 1); }
          }
        }
        const wasSeeing = a.aware >= 1 && this.elapsed - a.lastSeen < 2;
        const it = think(a, sq, mates, { sees, px: vx0, py: vy0, gain }, w, dt);
        if (!wasSeeing && a.aware >= 1 && sees) f.contact = this.elapsed;
        if (f.blind > 0) { it.fire = false; it.move = null; }
        // flee a live frag nearby
        // they only react once it's landed nearby and they've noticed it (not everyone does in time)
        const frag = this.nades.find((n) => n.kind === 'frag' && n.by !== a.id && n.z < 0.3 && n.bounced > 0 && Math.hypot(n.x - a.x, n.y - a.y) < 6
          && n.fuse < NADE.frag.fuse - 1.2 && ((n.id * 7 + a.id.charCodeAt(1)) % 10) < 6);
        if (frag) { const fa = Math.atan2(a.y - frag.y, a.x - frag.x); const g = this.nav.nearest(a.x + Math.cos(fa) * 7, a.y + Math.sin(fa) * 7, 4); if (g) { it.move = g; it.speed = 4; it.fire = false; } }
        // turn and move
        if (it.face !== null) a.facing += Phaser.Math.Clamp(wrapAngle(it.face - a.facing), -dt * 4.2, dt * 4.2);
        a.stance = it.stance;
        if (it.move) {
          const mdx = it.move[0] - a.x, mdy = it.move[1] - a.y, md = Math.hypot(mdx, mdy);
          if (md > 0.05) {
            const sp = it.speed * (a.stance === 'crouch' ? 0.6 : 1), step = Math.min(md, sp * dt);
            if (it.face === null) a.facing += Phaser.Math.Clamp(wrapAngle(Math.atan2(mdy, mdx) - a.facing), -dt * 5, dt * 5);
            const px = a.x, py = a.y;
            [a.x, a.y] = this.collide(a.x + mdx / md * step, a.y + mdy / md * step, 0.24);
            const mv = Math.hypot(a.x - px, a.y - py); f.stepAcc += mv;
            if (f.stepAcc > (sp > 3 ? 1.35 : 0.8)) {
              f.stepAcc = 0; const dP = Math.hypot(a.x - this.x, a.y - this.y);
              if (dP < (sp > 3 ? 28 : 16) * (this.cond.rain ? 0.6 : 1)) sfxStep(this.L.surfaces.find((s) => inRect(a.x, a.y, s.r))?.s ?? 'concrete', sp > 3, dP, Phaser.Math.Clamp((a.x - this.x) / 12, -1, 1));
            }
            // open doors in the way
            for (const d of this.doors) {
              const [mx, my] = this.doorMid(d);
              if (Math.hypot(a.x - mx, a.y - my) < 1.1 && Math.abs(wrapAngle(d.target - d.closed)) < 0.1) { d.target = d.open; sfxDoor(true); }
            }
          }
        }
        // animate: legs from how far they actually moved, upper body from what they're doing
        f.vx += ((a.x - f.px) / dt - f.vx) * Math.min(1, dt * 12); f.vy += ((a.y - f.py) / dt - f.vy) * Math.min(1, dt * 12); f.px = a.x; f.py = a.y;
        f.flinch -= dt; f.throwT += dt;
        const fup: UpperFrame = f.flinch > 0 ? 'flinch' : f.throwT < 0.15 ? 'th2' : f.throwT < 0.45 ? 'th3' : a.reloadT > 0 ? reloadFrame(1 - a.reloadT / AI.reload) : 'idle';
        f.s.update({ x: a.x, y: a.y, facing: a.facing, vx: f.vx, vy: f.vy, stance: a.stance, running: Math.hypot(f.vx, f.vy) > 2.6, upper: fup,
          kick: it.fire ? 3 : 0, roll: f.flinch > 0 ? -0.15 : 0, bob: 0 }, dt);
        if (it.fire) this.foeFire(f, vx0, vy0, dist);
        if (it.throwAt) {
          const n = throwNade('frag', a.x, a.y, it.throwAt[0] + (this.rand() - 0.5) * 3, it.throwAt[1] + (this.rand() - 0.5) * 3, a.id);
          this.nades.push(n); f.throwT = 0; sfxToss(dist, Phaser.Math.Clamp((a.x - this.x) / 12, -1, 1));
        }
        if (a.state === 'combat') this.startCombat();
      }
    }
  }
  private lastShot = -9;
  private foeFire(f: Foe, vx0: number, vy0: number, dist: number) {
    const a = f.a, moving = Math.hypot(this.vx, this.vy) > 0.5;
    const pan = Phaser.Math.Clamp((a.x - this.x) / 12, -1, 1);
    sfxGun({ power: 1.15, suppressed: false, distance: dist, pan });
    // accuracy: worse at range, against a moving target, in the dark, and while they're moving
    const dark = this.light === 'night' ? 0.03 : this.light === 'dusk' ? 0.012 : 0;
    const settling = Math.max(0, 1.5 - (this.elapsed - (f.contact ?? this.elapsed))) * 0.05;   // first shots after contact are wild
    const supp = f.supp > 0 ? 0.06 : 0;                                                            // your near misses throw them off
    const err = (this.rand() - 0.5) * 2 * (0.028 + dist * 0.0032 + (moving ? 0.06 : 0) + dark + (a.path.length ? 0.05 : 0) + settling + supp);
    const ang = a.facing + err, mx = a.x + Math.cos(ang) * 0.7, my = a.y + Math.sin(ang) * 0.7;
    const tr = traceShot(this.near((mx + vx0) / 2, (my + vy0) / 2, dist / 2 + 2), [{ id: 'player', x: vx0, y: vy0, r: this.stance === 'prone' ? 0.3 : 0.25, lowCover: this.stance !== 'stand' }], mx, my, ang, 80, 0.72);
    this.tracers.push({ x0: mx, y0: my, x1: mx + Math.cos(ang) * tr.end, y1: my + Math.sin(ang) * tr.end, t: 0.06, c: 0xffb070 });
    for (const ev of tr.events) this.impact(ev.x, ev.y, ev.m, ev.through, ang, ev.id);
    if (tr.hit) this.takeHit(34 * tr.hit.energy, 'Coalition rifleman · SV-47');
    else if (Math.abs(-(vx0 - mx) * Math.sin(ang) + (vy0 - my) * Math.cos(ang)) < 1.2) { this.hitFlash = Math.min(0.5, this.hitFlash + 0.08); this.cameras.main.shake(60, 0.002 * settings.shake); }   // close miss: suppression
  }

  // ------------------------------------------------------------------ drawing
  private drawDoors() {
    const g = this.doorG; g.clear();
    for (const d of this.doors) {
      const ex = d.hx + Math.cos(d.ang) * d.len, ey = d.hy + Math.sin(d.ang) * d.len;
      g.lineStyle(9, 0x241c16, 1).lineBetween(d.hx * PPM, d.hy * PPM, ex * PPM, ey * PPM);
      g.lineStyle(5, d.id.includes('front') ? 0x6a8a96 : 0x7a5a3c, 1).lineBetween(d.hx * PPM, d.hy * PPM, ex * PPM, ey * PPM);
      g.fillStyle(0x3a3a3a, 1).fillCircle(d.hx * PPM, d.hy * PPM, 5);
    }
  }
  private drawLight(vx0: number, vy0: number) {
    const c = this.cond, half = (this.ads > 0.5 ? 38 : 55) * D2R, soft = 14 * D2R, torch = this.torch && c.torch > 0;
    const beamRange = this.light === 'night' ? 24 : 16, beamHalf = 20 * D2R, reach = Math.max(c.range, beamRange) + 2;
    const sol = this.nearSight(vx0, vy0, reach), sm = this.smokes.length > 0;
    const smoke = (a: number, r: number) => (sm ? Math.min(r, smokeRange(this.smokes, vx0, vy0, a)) : r);
    const range = (a: number) => smoke(a, torch && Math.abs(wrapAngle(a - this.facing)) < beamHalf ? Math.max(c.range, beamRange) : c.range);
    this.poly = visibility(sol, vx0, vy0, this.facing, half, range, 150);
    this.circ = circleVisibility(sol, vx0, vy0, 1.5, 40);
    const L = this.lit; L.begin();
    const wide = visibility(sol, vx0, vy0, this.facing, half + soft, (a) => smoke(a, c.range), 170).slice(1);
    L.cone(vx0, vy0, wide, Math.round(170 * soft / (2 * (half + soft))) + 2, c.range);
    L.pool(vx0, vy0, circleVisibility(sol, vx0, vy0, 2.2, 40), this.light === 'night' ? 0x101418 : 0x2a2a2a);
    if (torch) L.beam(vx0, vy0, visibility(sol, vx0, vy0, this.facing, beamHalf, (a) => smoke(a, beamRange), 60).slice(1), beamRange, this.light === 'night' ? 1 : 0.6);
    if (this.flash > 0) L.pool(vx0 + Math.cos(this.facing) * 0.8, vy0 + Math.sin(this.facing) * 0.8, circleVisibility(sol, vx0 + Math.cos(this.facing) * 0.8, vy0 + Math.sin(this.facing) * 0.8, 4, 32), this.gun.def.suppressed ? 0x302a20 : 0x806a48);
    L.end();
  }
  private drawEffects(dt: number, vx0: number, vy0: number) {
    const g = this.fxg; g.clear();
    this.lit.rain(g, dt, this.roofs.map((r) => r.inside));
    this.tracers = this.tracers.filter((t) => (t.t -= dt) > 0);
    for (const t of this.tracers) g.lineStyle(2, t.c, Math.min(1, t.t * 20)).lineBetween(t.x0 * PPM, t.y0 * PPM, t.x1 * PPM, t.y1 * PPM);
    for (const c of this.casings) {
      if (c.delay > 0) { c.delay -= dt; continue; }
      c.t -= dt; c.x += c.vx * dt; c.y += c.vy * dt; c.vx *= 0.9; c.vy *= 0.9;
      g.fillStyle(c.c, 1).fillRect(c.x * PPM - 3, c.y * PPM - 1 - Math.sin(Math.max(0, c.t) / 0.35 * Math.PI) * 10, 6, 3);
      if (c.t <= 0) this.decals.fillStyle(c.c, 1).fillRect(c.x * PPM - 3, c.y * PPM - 1, 6, 3);
    }
    this.casings = this.casings.filter((c) => c.t > 0 || c.delay > 0);
    this.particles = this.particles.filter((q) => (q.life -= dt) > 0);
    for (const q of this.particles) { q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.92; q.vy *= 0.92; g.fillStyle(q.c, q.life / q.max).fillCircle(q.x * PPM, q.y * PPM, q.size * (q.c === 0xffd27a ? 1 : 1 + (1 - q.life / q.max))); }
    if (this.flash > 0) {
      this.flash -= dt;
      const mx = (vx0 + Math.cos(this.facing) * 0.82) * PPM, my = (vy0 + Math.sin(this.facing) * 0.82) * PPM, big = this.gun.def.suppressed ? 0.4 : 1;
      g.fillStyle(0xfff2c0, 0.9).fillCircle(mx, my, 10 * big);
      g.fillStyle(0xffb050, 0.6).fillTriangle(mx, my, mx + Math.cos(this.facing - 0.25) * 34 * big, my + Math.sin(this.facing - 0.25) * 34 * big, mx + Math.cos(this.facing + 0.25) * 34 * big, my + Math.sin(this.facing + 0.25) * 34 * big);
    }
    // grenades in flight (drawn higher = bigger) and the throw preview
    for (const n of this.nades) { const s = 5 + n.z * 2.5; g.fillStyle(0x000000, 0.35).fillCircle(n.x * PPM + 4, n.y * PPM + 4, 5); g.fillStyle(n.kind === 'frag' ? 0x3a4a30 : n.kind === 'smoke' ? 0x8a8a84 : 0x2a2a2a, 1).fillCircle(n.x * PPM, n.y * PPM - n.z * 18, s); }
    if (this.gHeld >= 0) {
      const p = this.input.activePointer, under = this.elapsed - this.gHeld < 0.25;
      const ang = Math.atan2(p.worldY / PPM - vy0, p.worldX / PPM - vx0), d = Math.min(Math.hypot(p.worldX / PPM - vx0, p.worldY / PPM - vy0), under ? 7 : 26);
      for (let i = 1; i <= 14; i++) { const t = i / 14, hgt = Math.sin(t * Math.PI) * d * 0.18; g.fillStyle(0xECEAE4, 0.5).fillCircle((vx0 + Math.cos(ang) * d * t) * PPM, (vy0 + Math.sin(ang) * d * t) * PPM - hgt * PPM * 0.4, 4); }
      g.lineStyle(2, 0xE8772E, 0.8).strokeCircle((vx0 + Math.cos(ang) * d) * PPM, (vy0 + Math.sin(ang) * d) * PPM, 0.6 * PPM);
    }
    // smoke clouds: soft puffs that drift a little
    const sg = this.smokeG; sg.clear();
    for (const s of this.smokes) {
      const r = smokeRadius(s); if (r < 0.1) continue;
      for (let i = 0; i < 18; i++) {
        const a = i * 2.4 + s.age * 0.05 * (i % 2 ? 1 : -1), rr = r * (0.2 + 0.6 * ((i * 37) % 10) / 10);
        sg.fillStyle(0xb4b6b2, 0.3).fillCircle((s.x + Math.cos(a) * rr * 0.8 + s.age * 0.04) * PPM, (s.y + Math.sin(a) * rr * 0.8) * PPM, r * (0.45 + 0.1 * (i % 3)) * PPM);
      }
    }
    const nearDoor = this.doors.some((d) => { const [mx, my] = this.doorMid(d); return Math.hypot(this.x - mx, this.y - my) < 1.4; });
    const lt = this.nearLoot();
    if ((nearDoor || lt) && !this.note && !this.hm.open) this.say(lt ? `F · ${lt.kind === 'body' ? 'Search' : 'Open'} ${lt.name.toLowerCase()}` : 'F · Door');
  }
  private drawDebug() {
    const g = this.dbgG; g.clear(); if (!this.dbg.on) return;
    const col: Record<string, number> = { brick: 0xff5050, wood: 0xffb050, door: 0xffd050, glass: 0x50d0ff, car: 0xc050ff, low: 0x50ff80 };
    for (const s of this.near(this.x, this.y, 25)) g.lineStyle(2, col[s.m] ?? 0xffffff, 0.9).strokeRect(s.r[0] * PPM, s.r[1] * PPM, (s.r[2] - s.r[0]) * PPM, (s.r[3] - s.r[1]) * PPM);
    for (const f of this.foes) {
      g.lineStyle(2, f.a.alive ? 0xff3030 : 0x666666, 0.8).strokeCircle(f.a.x * PPM, f.a.y * PPM, 0.28 * PPM);
      if (f.a.path.length) { g.lineStyle(2, 0xffd050, 0.6).beginPath(); g.moveTo(f.a.x * PPM, f.a.y * PPM); for (const q of f.a.path) g.lineTo(q[0] * PPM, q[1] * PPM); g.strokePath(); }
      if (f.a.cover) g.fillStyle(0x50ff80, 0.8).fillCircle(f.a.cover[0] * PPM, f.a.cover[1] * PPM, 8);
    }
  }
}
