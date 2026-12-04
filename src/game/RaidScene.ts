// 0.5 raid: the whole Willamette Valley map (1.5 x 1.1 km), true scale (96 px = 1 m), streamed around you, with Coalition squads spread across it.
// Game rules live in src/sim (pure, tested); this scene handles input, drawing, sound and feel.
import Phaser from 'phaser';
import { Hud, ZoneState } from '../ui/hud';
import { BloodVignette, Crosshair, Debug } from '../ui/overlays';
import { EXPLORE_TRACKS, playMusic, sfxBoom, sfxClick, sfxClunk, sfxDoor, sfxFlash, sfxFlesh, sfxGlass, sfxGun, sfxHeartbeat, sfxHiss, sfxImpact, sfxMed, sfxPin,
  sfxReload, sfxStep, sfxToss, stopMusic, sfxRustle, sfxFlush, sfxBark, sfxHonk } from '../audio';
import { MapScreen, pinnedExtract } from '../ui/map';
import { CARCASS, preloadAnimals, Wildlife } from './wildlife';
import { bound, onSettings, settings } from '../settings';
import { Post } from './post';
import { openSettings } from '../ui/settingsScreen';
import { EventBus } from '../core/events';
import { makeRng } from '../core/rng';
import { PRIMARIES, WeaponDef, WEAPONS } from '../data/weapons';
import { Gun, SpreadCtx, Stance } from '../sim/weapon';
import { clearSight, Material, Solid, Target, traceShot } from '../sim/ballistics';
import { conditions, Conditions, Light, Weather, visibility, circleVisibility } from '../sim/vision';
import { inRect, pointInPoly, Pt, rayRect, Rect, wrapAngle } from '../sim/geom';
import { LocalNav, Nav } from '../sim/nav';
import { AI, Agent, AIWorld, armAgent, Busy, Fac, hear, makeAgent, makeSquad, NavLike, Role, Squad, think } from '../sim/ai';
import { FAC_NAME, gunArt, hostile, MILITIA_LAST, MILITIA_WARN, rollMember } from './factions';
import { apply as applyMed, armsHurt, Body, cantUse, damage, felt, hitZone, legsHurt, MED, MedId, MEDS, NAMES, newBody, tick as tickBody, treat, Zone, ZONE_HP, ZONES } from '../sim/medical';
import { fragDamage, NADE, Nade, NadeKind, shielding, Smoke, smokeBlocks, smokeRadius, smokeRange, stepNade, throwNade } from '../sim/grenade';
import { Lighting, setLightRes } from './lighting';
import { FullFrame, reloadFrame, Rig, UpperFrame } from './rig';
import { HealthMenu, Procedure } from '../ui/health';
import { composeSheets, layersFor, preloadLayers } from './wear';
import { AMMO_FOR, item } from '../data/items';
import { withMods } from '../data/weapons';
import { Collider, COVER, Extract, FloorData, Ground, PLANT, Plant, SLOW, SolidGrid, Stair, Streamer, SURFACE, WorldData } from './world';
import { ALL, add as kitAdd, burden, clone, count as kitCount, Kit, mk, QUICK, Stack, stacks as kitStacks, specialEquipped, take as kitTake } from '../sim/inventory';
import { coalitionKit, LootKind, rollLoot } from '../sim/economy';
import { fits, Loot, move as invMove, quickMove, takeAll, toLoot } from '../sim/transfer';
import type { Risk } from '../sim/profile';

const PPM = 96, D2R = Math.PI / 180;
/** Settings → Gameplay → Difficulty: enemy aim error and spotting speed. */
const DIFF = { easy: { aim: 1.45, spot: 0.6 }, normal: { aim: 1, spot: 1 }, hard: { aim: 0.75, spot: 1.4 } } as const;
/** 0..1 from a string: which doors start locked (same in every raid at the same time of day). */
const lockHash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296; };

const FWD = { stand: 40 * D2R, prone: 0 };          // the art faces 40° (standing) / 0° (prone)
const RAID_SECONDS = 35 * 60;
/** Chance a plate of this class stops a rifle round (by armour class). */
const PLATE: Record<number, number> = { 0: 0, 2: 0.35, 3: 0.55, 4: 0.72, 5: 0.85, 6: 0.92 };
const UNARMED = Gun.fromRounds({ ...WEAPONS.p19, name: 'UNARMED' }, 0).gun;

type Level = WorldData;
export interface Resume { x: number; y: number; left: number; body: Body }
export interface RaidResult { resume?: Resume; outcome: 'extracted' | 'kia' | 'mia' | 'quit' | 'saved'; place: string; time: number; shots: number; hits: number; kills: number; killedBy?: string; kit: Kit; extract?: string; fatal?: string; }
interface Door { id: string; hx: number; hy: number; len: number; closed: number; open: number; ang: number; target: number; lv: number; locked?: boolean; kicks?: number }
/** A round in flight (0.6.5): it travels at the gun's muzzle velocity and drops, so long shots need leading and holdover. */
interface Round { x: number; y: number; a: number; v: number; dist: number; e: number; d: WeaponDef; g?: Gun; h0: number; bounced: number; by?: Foe; missed?: boolean }
interface Foe { nv?: boolean; clamb?: { x0: number; y0: number; x1: number; y1: number; t: number }; stuckT?: number; watching?: boolean; spath?: Pt[]; sgoal?: Stair | null; fac: Fac; gun: string; role: string; torch: boolean; tgt: Foe | null; scanT: number; watch: number; aimT: number; closeT: number; stairTo: Stair | null; prev: string; gone?: boolean;
  kit: { equip: Record<string, Stack>; items: Stack[] }; key: string; a: Agent; s: Rig; vis: number; stepAcc: number; blind: number; inside: number; ox: number; oy: number; contact?: number; supp: number; flinch: number; throwT: number; px: number; py: number; vx: number; vy: number; dead: boolean }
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
  private casings: { x: number; y: number; vx: number; vy: number; t: number; c: number; delay: number }[] = []; private roll = 0; private roofs: { inside: Rect }[] = [];
  private stream!: Streamer; private ground!: Ground; private grid!: SolidGrid<Solid>; private doorSolids: Solid[] = []; private lv = 0; private started = false;
  private heliT = -1; private extracting = false; private extractMsg = ''; private map!: MapScreen; private wild: Wildlife | null = null; private cueEl!: HTMLDivElement; private cuesL: { x: number; y: number; kind: string; t: number }[] = []; private heatT = 0; private hudParent!: HTMLElement; private inPlant: Plant | null = null; private flushed = new Set<Plant>();
  private decals!: Phaser.GameObjects.Graphics; private doorG!: Phaser.GameObjects.Graphics; private fxg!: Phaser.GameObjects.Graphics; private smokeG!: Phaser.GameObjects.Graphics; private dbgG!: Phaser.GameObjects.Graphics;
  private particles: Particle[] = []; private tracers: { x0: number; y0: number; x1: number; y1: number; t: number; c: number }[] = [];
  private flash = 0;
  // 0.6.5 mechanics
  private rounds: Round[] = []; private nv: 'off' | 'green' | 'white' = 'off'; private laserOn = true; private blocked = false;
  private meleeT = -1; private meleeHit = false; private meleeDef = { dmg: 14, time: 0.45, reach: 1.1 }; private clamb: { x0: number; y0: number; x1: number; y1: number; t: number } | null = null;
  private pick: { d: Door; t: number } | null = null; private topG!: Phaser.GameObjects.Graphics; private shadeG!: Phaser.GameObjects.Graphics; private thermal = false; private sun: [number, number, number] = [0, 0, 0];
  // player state (metres, radians)
  private x = 0; private y = 0; private vx = 0; private vy = 0; private facing = 0; private aim = 0;
  private stance: Stance = 'stand'; private stanceT = 0; private lean = 0; private leanDir = 0; private ads = 0; private adsToggled = false;
  private stam = 1; private stepAcc = 0; private lastRun = -9; private torch = false; private kick = 0;
  private guns: (Gun | null)[] = []; private gunUid: (number | null)[] = []; private kit!: Kit; private risk: Risk = 'standard';
  private loots: (Loot & { kind2?: LootKind; seed?: number; opened?: boolean; lv?: number })[] = []; private looting: (typeof this.loots)[number] | null = null; private searchT = -1; private lastExtract = ''; private gi = 0; private swapT = 0; private trigger = false; private triggerWas = false;
  private body: Body = newBody(); private hitFlash = 0; private beatT = 0; private blind = 0;
  private using: { id: MedId; t: number } | null = null;
  private nadeSel: NadeKind = 'frag'; private gHeld = -1; private throwT = 0;
  private nades: Nade[] = []; private smokes: Smoke[] = [];
  private foes: Foe[] = []; private squads: Squad[] = []; private elapsed = 0; private left = RAID_SECONDS; private heat = 1;
  private shots = 0; private hitsDone = 0; private kills = 0; private extractT = 0; private over = false; private combat = false; private paused = false;
  private poly: Pt[] = []; private circ: Pt[] = []; private nearPoly: Pt[] = []; private hudDirty = true; private note = ''; private noteT = 0; private killedBy = 'Coalition rifleman · SV-47';
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;

  constructor() { super('raid'); }

  private resumeD: Resume | null = null; private tipsOn = false; private tipI = 0; private lastHitFrom: [number, number, number] | null = null; private sprintOn = false; private quiet = false;
  init(data: { hudParent: HTMLElement; onEnd: (r: RaidResult) => void; kit: Kit; risk: Risk; light?: Light; weather?: Weather; resume?: Resume; tips?: boolean }) {
    this.resumeD = data.resume ?? null; this.tipsOn = !!data.tips; this.tipI = 0;
    this.onEnd = data.onEnd; this.kit = clone(data.kit); this.risk = data.risk;
    this.hudParent = data.hudParent;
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
        menu: (loc) => {
          const [w, i] = loc.split(':'), L = this.looting, st = w === 'equip' ? this.kit.equip[i as keyof Kit['equip']] : w === 'loot' ? L?.items[+i] : w === 'lootEquip' ? L?.equip?.[i as keyof Kit['equip']] : (this.kit[w as 'rig'] ?? [])[+i];
          if (!st) return [];
          const d = item(st.id), out: [string, () => void][] = [], inKit = w !== 'loot' && w !== 'lootEquip';
          if (d.med && inKit) out.push(['Use', () => { if (d.med === 'bandage' || d.med === 'painkillers') { this.hm.toggle(false); this.useMed(d.med); } else this.hm.show('health'); }]);
          if (d.nv) out.push([this.nv === 'off' ? 'Night vision down (N)' : 'Night vision up (N)', () => { this.nv = this.nv === 'off' ? d.nv! : 'off'; }]);
          const slot = (['primary', 'pistol', 'melee', 'helmet', 'armor', 'rig', 'pack'] as const).find((e) => fits(`equip:${e}`, st));
          if (slot && w !== 'equip' && w !== 'lootEquip') out.push([`Equip (${slot})`, () => { const m = invMove(this.kit, L ?? this.groundPile(), loc, `equip:${slot}`); if (m) this.say(m); this.kitChanged(); }]);
          out.push([inKit ? (L ? 'Move to ' + L.name.toLowerCase() : 'Drop') : 'Take', () => { if (inKit && !L) { const g = this.groundPile(); invMove(this.kit, g, loc, `loot:${g.items.length}`); this.looting = g; } else { const m = quickMove(this.kit, L, loc); if (m) this.say(m); } this.kitChanged(); }]);
          if (inKit) out.push(['Discard', () => { if (w === 'equip') delete this.kit.equip[i as keyof Kit['equip']]; else (this.kit[w as 'rig'])[+i] = null; this.say(`${d.name} discarded`); this.kitChanged(); }]);
          return out;
        },
      });
    this.flashed = document.createElement('div'); this.flashed.className = 'flashed overlay'; data.hudParent.prepend(this.flashed);
    this.loading = document.createElement('div'); this.loading.className = 'screen'; this.loading.style.background = '#050607';
    this.loading.innerHTML = '<p style="font:500 15px var(--head);letter-spacing:.3em;color:var(--mut)">WILLAMETTE VALLEY <span class="pct"></span></p>';
    data.hudParent.append(this.loading);
    const h = location.hash, r = Math.random();
    this.light = h.includes('night') ? 'night' : h.includes('dusk') ? 'dusk' : h.includes('day') ? 'day' : data.light ?? (r < 0.5 ? 'day' : r < 0.85 ? 'dusk' : 'night');
    const w = Math.random();
    this.weather = h.includes('rain') ? 'rain' : h.includes('fog') ? 'fog' : h.includes('clear') ? 'clear' : h.includes('overcast') ? 'overcast'
      : data.weather ?? (w < 0.45 ? 'overcast' : w < 0.65 ? 'clear' : w < 0.85 ? 'rain' : 'fog');
    this.cond = conditions(this.light, this.weather);
    Object.assign(this, { foes: [], squads: [], particles: [], tracers: [], nades: [], smokes: [], roofs: [], lv: 0, started: false, heliT: -1, extracting: false, doorSolids: [], body: newBody(), elapsed: 0, left: RAID_SECONDS, heat: 1,
      shots: 0, hitsDone: 0, kills: 0, extractT: 0, over: false, combat: false, paused: false, stance: 'stand', lean: 0, ads: 0, adsToggled: false, stam: 1, vx: 0, vy: 0,
      torch: this.light === 'night', casings: [], flinchT: 0, throwAnim: 9, doorT: 0, roll: 0, magDropped: true, gi: 0, swapT: 0, hitFlash: 0, leanDir: 0, blind: 0, using: null, gHeld: -1, throwT: 0, nadeSel: 'frag' });
    this.loots = []; this.looting = null; this.searchT = -1;
    this.guns = [null, null]; this.gunUid = [null, null]; this.buildGuns();
    this.gi = this.guns[0] ? 0 : 1;
  }

  preload() {
    const B = import.meta.env.BASE_URL + 'assets/';
    this.load.on('progress', (v: number) => { const p = this.loading.querySelector('.pct'); if (p) p.textContent = `· ${Math.round(v * 100)}%`; });
    this.load.once('filecomplete-json-world', (_k: string, _t: string, L: Level) => {
      for (const m of [...L.mats.filter((k) => k.startsWith('f_')), ...L.roofs]) this.load.image('mat_' + m, `${B}willamette/tiles/${m}.webp`);
      for (const [k, n] of Object.entries(L.treeKinds)) for (let i = 0; i < n; i++) this.load.image(`tr_${k}_${i}`, `${B}willamette/trees/${k}_${i}.png`);
      for (const [k, n] of Object.entries(L.plantKinds)) for (let i = 0; i < n; i++) this.load.image(`pl_${k}_${i}`, `${B}willamette/plants/${k}_${i}.png`);
      for (const k of ['tarp', 'bedroll', 'firering', 'grave', 'blind', 'drone', 'bag', 'foxhole', 'sign', 'mailbox', 'bones', 'haybale', 'burned']) this.load.image(`pr_${k}`, `${B}willamette/props/${k}.png`);
      for (let i = 0; i < 5; i++) for (const k of ['sedan', 'pickup']) this.load.image(`pr_${k}_${i}`, `${B}willamette/props/${k}_${i}.png`);
    });
    this.load.json('world', B + 'willamette/world.json');
    const sheet = { frameWidth: 160, frameHeight: 160 };
    preloadLayers(this, B); preloadAnimals(this, B); void sheet;
  }

  create() {
    this.L = this.cache.json.get('world');
    const L = this.L;
    this.windows = L.windows.map((w) => ({ ...w }));
    this.doors = L.doors.map((d) => { const a = (d.start === 'open' ? d.open : d.closed) * D2R; return { id: d.id, hx: d.hinge[0], hy: d.hinge[1], len: d.len, closed: d.closed * D2R, open: d.open * D2R, ang: a, target: a, lv: d.lv ?? 0, locked: d.start !== 'open' && lockHash(d.id + this.light) < 0.2 }; });
    this.roofs = L.buildings.map((b) => ({ inside: b.bounds }));
    // 0.6.5 proper shadows: every building throws one away from the sun (long at dusk, soft when overcast, none at night)
    {
      const len = this.light === 'day' ? 0.42 : this.light === 'dusk' ? 0.95 : 0, soft = this.cond.rain || this.weather === 'overcast' || this.weather === 'fog' ? 0.5 : 1;
      this.sun = [0.56 * len, 0.83 * len, (this.light === 'day' ? 0.3 : 0.22) * soft];
      if (len > 0) {
        const g = this.add.graphics().setDepth(8.9);
        for (const b of L.buildings) {
          const storeys = b.floors.filter((f) => (f.lv ?? 0) > 0).length + 1, h = /elevator|head house/i.test(b.name) ? 32 : storeys * 3.1 + 1.6;
          const [x0, y0, x1, y1] = b.bounds;
          for (const [k, a] of [[1.12, 0.45], [1, 1]] as [number, number][]) {          // a soft outer edge, then the core
            const dx = this.sun[0] * h * k * PPM, dy = this.sun[1] * h * k * PPM, X0 = x0 * PPM, Y0 = y0 * PPM, X1 = x1 * PPM, Y1 = y1 * PPM;
            g.fillStyle(0x0a0c10, this.sun[2] * a).beginPath(); g.moveTo(X0, Y0); g.lineTo(X1, Y0); g.lineTo(X1 + dx, Y0 + dy); g.lineTo(X1 + dx, Y1 + dy); g.lineTo(X0 + dx, Y1 + dy); g.lineTo(X0, Y1); g.closePath(); g.fillPath();
          }
        }
      }
    }
    this.rebuildSolids(true);
    this.ground = new Ground(L);
    this.stream = new Streamer(this, L, this.ground, new URL(import.meta.env.BASE_URL + 'assets/', location.href).href);   // absolute: the worker lives in a different folder
    // the AI walking grid needs the ground map (deep water); built once the ground worker has it
    this.stream.onReady = () => {
      const gaps: Rect[] = this.doors.filter((d) => !d.lv).map((d) => this.doorGap(d));
      // 0.6.8: enemies climb low walls, so long thin ones get a crossing point every 5 m
      const climbs: Rect[] = [];
      for (const c of L.colliders) {
        if (c.lv || c.m !== 'low') continue;
        const [x0, y0, x1, y1] = c.r, w = x1 - x0, h = y1 - y0;
        if (Math.min(w, h) > 2 || Math.max(w, h) < 2.5) continue;
        if (w < h) for (let y = y0 + 1; y < y1 - 0.5; y += 5) climbs.push([x0 - 0.6, y - 0.25, x1 + 0.6, y + 0.25]);
        else for (let x = x0 + 1; x < x1 - 0.5; x += 5) climbs.push([x - 0.25, y0 - 0.6, x + 0.25, y1 + 0.6]);
      }
      this.nav = new Nav(L.w, L.h, L.colliders.filter((c) => !c.lv && c.m !== 'foliage').map((c) => c.r), { passable: [...gaps, ...climbs] });
      const sp = this.ground.splat!, SW = Math.round(L.w / L.res), deep = L.mats.indexOf('deep'), k = L.res / this.nav.cell;
      for (let i = 0; i < sp.length; i++) if ((sp[i] & 0x7f) === deep) { const cx = (i % SW) * k, cy = Math.floor(i / SW) * k; for (let a = 0; a < k; a++) for (let b2 = 0; b2 < k; b2++) this.nav.block(cx + a, cy + b2); }
      this.wild = this.makeWildlife();
      this.spawnFactions();
      this.started = true; this.loading.remove();
      const KIND: Record<string, string> = { foot: 'ON FOOT', heli: 'HELICOPTER', vehicle: 'VEHICLE', paid: 'PAID', rep: 'MILITIA' };
      const RULE: Record<string, string> = { open: 'Open', holdout: 'Call it, then hold 2:00', fuel: 'Needs a fuel can', toll: 'Toll in cash', closed: 'Needs militia reputation' };
      this.hud.extracts(this.L.extracts.map((e) => [e.name, KIND[e.kind] ?? e.kind.toUpperCase(), e.rule === 'toll' ? `Toll · $${e.cost ?? 500}` : RULE[e.rule] ?? e.rule]));
    };
    this.decals = this.add.graphics().setDepth(4);
    this.drawStatic();
    this.doorG = this.add.graphics().setDepth(9);
    for (const sq of L.squads) {
      const squad = makeSquad(sq.id, sq.patrol); squad.flankSide = sq.id.length % 2 ? 1 : -1; this.squads.push(squad);
      sq.members.forEach(([x, y, f], i) => {
        const roles: Role[] = ['point', 'flank', 'cover'];
        const a = armAgent(makeAgent(`${sq.id}${i}`, sq.id, roles[i % 3], x, y, f), i), fk = coalitionKit((Date.now() + i * 977 + sq.id.charCodeAt(0) * 31) & 0xffff), key = `co_${a.id}`;
        const nv = this.coNv();
        composeSheets(this, key, layersFor('co', fk.equip, 'sv47', { nv: nv ? 'nvd' : null }));
        this.addFoe('coalition', a, fk as Foe['kit'], key, 'sv47', 'Coalition rifleman', nv);
      });
      // after dark, the dug-in squads hold their posts (sentries) instead of walking their routes
      if (this.light === 'night' && !/PATROL|ROAD/.test(sq.id)) { squad.sentry = true; squad.post = sq.post; }
    }
    [this.x, this.y] = L.spawns[Math.floor(Math.random() * L.spawns.length)];
    if (this.resumeD) { this.x = this.resumeD.x; this.y = this.resumeD.y; this.left = this.resumeD.left; this.body = this.resumeD.body; }   // save & quit: carry on where you left off
    this.facing = this.aim = Math.atan2(L.h / 2 - this.y, L.w / 2 - this.x);
    this.prevNv = this.nv; this.updateSprite();
    this.rig = new Rig(this, 'pl_legs', 'pl_up', 'pl_prone', 11);
    this.setupLoot();
    this.fxg = this.add.graphics().setDepth(12);
    this.smokeG = this.add.graphics().setDepth(23);
    this.topG = this.add.graphics().setDepth(31);   // above the light map: laser, thermal glow
    this.shadeG = this.add.graphics().setDepth(10.6);   // soft drop shadows under people
    this.dbgG = this.add.graphics().setDepth(40);
    const cam = this.cameras.main; cam.setBounds(0, 0, L.w * PPM, L.h * PPM); cam.setBackgroundColor('#000');
    cam.setZoom(this.zoomFor()); setLightRes(settings.lightRes); this.lit = new Lighting(this, this.cond);
    this.post = new Post(this, this.light === 'night' ? 0.45 : this.cond.rain ? 0.95 : 0.6); this.applyGfx();
    const offSettings = onSettings(() => this.applyGfx());
    this.scale.on('resize', this.fit, this); cam.centerOn(this.x * PPM, this.y * PPM);

    const kb = this.input.keyboard!;
    // each action keeps its default key's name in code; Settings → Controls decides which real key it is
    const names = 'W,A,S,D,SHIFT,C,Z,Q,E,R,H,X,T,F,L,G,B,M,ONE,TWO,FOUR,FIVE,SIX,SEVEN,EIGHT,ESC,BACKTICK,TAB,V,N,K,SPACE,ALT'.split(',');
    this.keys = kb.addKeys(Object.fromEntries(names.map((n) => [n, bound(n)]))) as Record<string, Phaser.Input.Keyboard.Key>;
    this.keys.H.on('down', () => this.hud.toggle());
    this.keys.M.on('down', () => { if (!this.over && !this.paused && this.started) { this.map.toggle(); sfxClick(); } });
    this.keys.X.on('down', () => { if (this.gun.cycleMode()) { sfxReload('mode'); this.hudDirty = true; if (!this.act) this.playAct(['mode1', 'mode2', 'mode1'], 0.35); } else this.say(`${this.gun.def.name}: ${this.gun.def.modes[0].toLowerCase()} only`); });
    this.keys.C.on('down', () => this.setStance(settings.crouchHold ? 'crouch' : this.stance === 'crouch' ? 'stand' : 'crouch'));
    this.keys.C.on('up', () => { if (settings.crouchHold && this.stance === 'crouch') this.setStance('stand'); });
    this.keys.SHIFT.on('down', () => { if (settings.sprintToggle) this.sprintOn = !this.sprintOn; });
    kb.addCapture('ALT');
    this.keys.Z.on('down', () => this.setStance(this.stance === 'prone' ? 'crouch' : 'prone'));
    this.keys.R.on('down', () => { if (this.swapT <= 0 && !this.using && this.gun.reload()) { sfxReload(this.gun.def.perShell ? 'shell' : 'mag'); this.reloadTotal = this.gun.reloadLeft || 1; this.magDropped = !!this.gun.def.perShell; this.hudDirty = true; } });
    this.keys.T.on('down', () => { this.say(`${this.gun.def.name}: ${this.gun.check()}`); if (!this.act && !this.gun.reloading) this.playAct(['magchk1', 'magchk2', 'magchk2', 'magchk3'], 0.9); });
    this.keys.F.on('down', () => { if (this.hm.open) this.hm.takeAll(); else this.interact(); });
    this.keys.L.on('down', () => { this.torch = !this.torch; sfxClick(); });
    this.keys.V.on('down', () => this.melee());
    this.keys.SPACE.on('down', () => this.tryClamber());
    this.keys.K.on('down', () => { if (!this.gun.def.laser) return this.say('No laser on this gun'); this.laserOn = !this.laserOn; sfxClick(); });
    this.keys.N.on('down', () => {
      const nv = kitStacks(this.kit).map((st) => item(st.id).nv).find(Boolean);
      if (!nv) return this.say('No night vision · buy goggles from Ruiz');
      this.nv = this.nv === 'off' ? nv : 'off'; sfxReload('mode'); this.say(this.nv === 'off' ? 'Night vision up' : 'Night vision down');
    });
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
    this.keys.ESC.on('down', () => { if (this.map.open) { this.map.toggle(false); return; } if (this.hm.open) { this.hm.toggle(false); this.closeLoot(); } else this.togglePause(); });
    this.keys.BACKTICK.on('down', () => this.dbg.toggle());
    this.input.mouse?.disableContextMenu();
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => { if (p.rightButtonDown() && settings.adsToggle) this.adsToggled = !this.adsToggled; });

    // what enemies hear
    this.bus.on('shot', (e) => { if (e.by === 'player') this.enemiesHear(e.x, e.y, e.loud, 'shot'); });
    this.bus.on('step', (e) => this.enemiesHear(e.x, e.y, (e.run ? 14 : e.surface === 'gravel' ? 6 : 3.5) * this.cond.hearing, 'step'));
    this.bus.on('glass', (e) => this.enemiesHear(e.x, e.y, 30, 'glass'));
    this.bus.on('boom', (e) => this.enemiesHear(e.x, e.y, e.kind === 'smoke' ? 15 : 70, 'boom'));

    this.map = new MapScreen(this.hudParent, import.meta.env.BASE_URL + 'assets/', L.w, L.h, L.extracts, L.zones);
    this.cueEl = document.createElement('div'); this.cueEl.className = 'cues overlay'; this.hudParent.append(this.cueEl);
    this.hud.heat(this.heat); this.hud.stance('STAND');
    this.hud.location(null, `WILLAMETTE VALLEY · ${this.cond.label}`);
    this.refreshBody();
    if (settings.exploreMusic) playMusic(EXPLORE_TRACKS, { volume: 0.45, fade: 6000 }); else stopMusic(2000);
    (window as unknown as { __raid?: RaidScene }).__raid = this;   // handy for automated playtests
    this.events.once('shutdown', () => {
      [this.hud, this.xh, this.blood, this.dbg, this.hm, this.map].forEach((u) => u.destroy()); this.flashed.remove(); this.loading.remove(); this.cueEl.remove(); this.wild?.destroy();
      this.bus.clear(); this.scale.off('resize', this.fit, this); this.lit.destroy(); this.stream.destroy(); this.post.destroy(); offSettings();
    });
  }

  // ------------------------------------------------------------------ setup helpers
  private get gun(): Gun { return this.guns[this.gi] ?? this.guns.find(Boolean) ?? UNARMED; }
  private gunId() { return this.guns[this.gi] ? this.gun.def.id : this.guns.find(Boolean) ? this.gun.def.id : null; }
  /** 11.25 m of world vertically on any screen (falls back to the window size if the game hasn't been laid out yet). */
  private zoomFor() { return Math.max(200, this.scale.height || innerHeight) / 1080; }
  private fit() { this.cameras.main.setZoom(this.zoomFor()); this.lit?.resize(); }
  /** Walls, cover and trees on your floor go in a spatial grid (rebuilt only when a window breaks or you change floor); closed doors are checked separately each frame. */
  private rebuildSolids(all = false) {
    if (all || !this.grid) {
      this.solids = (this.L.colliders as Collider[]).filter((c) => (c.lv ?? 0) === this.lv).map((c) => {
        if (c.m === 'glass' && this.windows[c.win!]?.broken) return { r: c.r, m: 'low' as Material, id: c.win };
        return { r: c.r, m: c.m, id: c.tree ? 'tree' : c.hedge ? 'hedge' : c.win };
      });
      this.grid = new SolidGrid(this.solids);
    }
    this.doorSolids = [];
    for (const d of this.doors) {
      if (d.lv !== this.lv) continue;
      if (Math.abs(wrapAngle(d.ang - d.closed)) < 8 * D2R) {
        const ex = d.hx + Math.cos(d.closed) * d.len, ey = d.hy + Math.sin(d.closed) * d.len;
        this.doorSolids.push({ r: [Math.min(d.hx, ex) - 0.04, Math.min(d.hy, ey) - 0.04, Math.max(d.hx, ex) + 0.04, Math.max(d.hy, ey) + 0.04], m: 'door', id: d.id });
      }
    }
  }
  /** Solids within `r` metres of a point. */
  private near(x: number, y: number, r: number) {
    const out = this.grid.query(x - r, y - r, x + r, y + r);
    for (const s of this.doorSolids) if (s.r[2] > x - r && s.r[0] < x + r && s.r[3] > y - r && s.r[1] < y + r) out.push(s);
    return out;
  }
  /** Same, for sight: thin tree trunks stop bullets but don't hide what's behind them. */
  private nearSight(x: number, y: number, r: number) { return this.near(x, y, r).filter((s) => s.id !== 'tree'); }
  private nearView(x: number, y: number, r: number) { return this.near(x, y, r).filter((s) => s.id !== 'tree' && s.m !== 'foliage'); }
  /** Which floor the player is on: 0 ground, 1 upstairs, -1 basement. */
  private surfaceCond: Conditions | null = null;
  private changeLevel(to: number) {
    this.lv = to; this.rebuildSolids(true); sfxDoor(false);
    // below ground there's no daylight: only the faint light down the stairs and whatever light you brought
    if (to < 0 && !this.surfaceCond) {
      this.surfaceCond = this.cond;
      this.cond = { ...this.cond, label: 'BELOW GROUND · DARK', range: 3.2, fade: 0.2, inside: 0x161a22, outside: 0x020203, torch: 0xf4e8d2, enemySpot: 0.35, rain: false };
      this.lit.c = this.cond;
    } else if (to >= 0 && this.surfaceCond) { this.cond = this.surfaceCond; this.surfaceCond = null; this.lit.c = this.cond; }
    this.say(to > 0 ? 'Upstairs' : to < 0 ? (this.torch ? 'Below ground' : 'Pitch dark down here · L for your flashlight') : 'Ground floor');
  }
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
    for (const [i, l] of this.L.loot.entries()) this.loots.push({ name: l.name, kind: 'container', items: [], x: l.x, y: l.y, lv: l.lv ?? 0, kind2: l.kind as LootKind, seed: (Date.now() + i * 7919) & 0xffffff });
    for (const c of this.L.colliders as Collider[]) {
      if (c.vehicle || c.dumpster) { const x = (c.r[0] + c.r[2]) / 2, y = (c.r[1] + c.r[3]) / 2; this.loots.push({ name: c.vehicle ? 'Car trunk' : 'Dumpster', kind: 'container', items: [], x, y, kind2: c.vehicle ? 'trunk' : 'dumpster', seed: (Date.now() + x * 131 + y) & 0xffffff }); }
    }
    // 0.6.8: every locked door has something worth the trouble behind it (a lockbox just inside the room)
    for (const d of this.doors) {
      if (!d.locked) continue;
      const [mx, my] = this.doorMid(d), n = d.closed + Math.PI / 2, b = this.L.buildings.find((q) => inRect(mx, my, [q.bounds[0] - 0.5, q.bounds[1] - 0.5, q.bounds[2] + 0.5, q.bounds[3] + 0.5]));
      if (!b) continue;
      let best: [number, number] | null = null;
      for (const sgn of [1, -1]) for (const k of [1.4, 1.0]) {
        const x = mx + Math.cos(n) * k * sgn, y = my + Math.sin(n) * k * sgn;
        if (!best && inRect(x, y, b.bounds) && !this.nearLv(x, y, 0.4, d.lv).some((q) => q.m !== 'foliage' && inRect(x, y, [q.r[0] - 0.3, q.r[1] - 0.3, q.r[2] + 0.3, q.r[3] + 0.3]))) best = [x, y];
      }
      if (best) this.loots.push({ name: 'Lockbox', kind: 'container', items: [], x: best[0], y: best[1], lv: d.lv, kind2: 'locked', seed: (Date.now() + mx * 977 + my * 31) & 0xffffff });
    }
  }
  private nearLoot() {
    let best: (typeof this.loots)[number] | null = null, bd = 1.6;
    for (const l of this.loots) { if ((l.lv ?? 0) !== this.lv) continue; const reach = l.kind2 === 'trunk' || l.kind2 === 'dumpster' ? 3.0 : 1.6, d = Math.hypot(this.x - l.x, this.y - l.y); if (d < reach && d < bd + (reach - 1.6)) { bd = d; best = l; } }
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
    this.loots.push({ name: f.role, kind: 'body', items, equip: { ...f.kit.equip } as Loot['equip'], x: f.a.x, y: f.a.y, lv: f.a.lv });
  }
  /** A shot animal becomes a carcass you can search for meat and a hide. */
  private addCarcass(sp: keyof typeof CARCASS, x: number, y: number) {
    const c = CARCASS[sp], items: (Stack | null)[] = c.items.map(([id, n]) => mk(id, n, { found: true })); while (items.length < 4) items.push(null);
    this.loots.push({ name: c.name, kind: 'container', items, x, y, lv: 0, opened: true });
    this.decals.fillStyle(0x4a0f0c, 0.7).fillEllipse(x * PPM + 6, y * PPM + 4, sp === 'deer' ? 80 : 30, sp === 'deer' ? 50 : 20);
  }

  // ------------------------------------------------------------------ 0.6.5: rounds in flight
  /** Move every round along; it can hit people, animals and walls, glance off hard surfaces, or drop into the ground. */
  private stepRounds(dt: number) {
    if (!this.rounds.length) return;
    const G = 9.81, foeT: Target[] = this.foes.filter((f) => f.a.alive && f.a.lv === this.lv).map((f) => ({ id: f.a.id, x: f.a.x, y: f.a.y, r: 0.28, lowCover: f.a.stance === 'crouch' }));
    const targets = [...foeT];
    if (this.wild && this.lv === 0) targets.push(...this.wild.targets(this.x, this.y, 460));
    const me: Target = { id: 'player', x: this.x, y: this.y, r: this.stance === 'prone' ? 0.3 : 0.25, lowCover: this.stance !== 'stand' };
    const keep: Round[] = [];
    for (const r of this.rounds) {
      // 0.6.8: enemy rounds fly the same way; they can hit you or a rival faction, never their own side
      const tg = r.by ? [me, ...foeT.filter((t) => { const o = this.foes.find((q) => q.a.id === t.id); return o && o !== r.by && o.fac !== r.by!.fac; })] : targets;
      const step = Math.min(r.v * dt, 460 - r.dist), ca = Math.cos(r.a), sa = Math.sin(r.a);
      // drop below the line of aim (sights zeroed at 100 m for rifles, 50 m for pistols and shotguns)
      const Z = r.v > 600 ? 100 : 50, dropAt = (dd: number) => 0.5 * G * (dd / r.v) ** 2 - 0.5 * G * (Z / r.v) ** 2 * (dd / Z);
      let end = step, groundAt = -1;
      for (let k = 1; k <= 4; k++) { const dd = r.dist + step * k / 4; if (dropAt(dd) > r.h0) { groundAt = step * (k - 1) / 4 + step / 8; break; } }
      if (groundAt >= 0) end = groundAt;
      const tr = traceShot(this.near(r.x + ca * end / 2, r.y + sa * end / 2, end / 2 + 1), tg, r.x, r.y, r.a, end, r.d.pen);
      this.tracers.push({ x0: r.x, y0: r.y, x1: r.x + ca * tr.end, y1: r.y + sa * tr.end, t: r.by ? 0.05 : 0.035, c: r.by ? 0xffb070 : 0xffe6a0 });
      // an enemy round passing close by: you feel it (suppression), once per round
      if (r.by && !r.missed && !(tr.hit && tr.hit.target.id === 'player')) {
        const t = Math.max(0, Math.min(tr.end, (this.x - r.x) * ca + (this.y - r.y) * sa));
        if (Math.hypot(r.x + ca * t - this.x, r.y + sa * t - this.y) < 1.2) { r.missed = true; this.hitFlash = Math.min(0.5, this.hitFlash + 0.08); this.cameras.main.shake(60, 0.002 * settings.shake); }
      }
      for (const [lx, ly] of this.stream.plantsHit(r.x, r.y, r.a, tr.end)) for (let i = 0; i < 3; i++) this.particles.push({ x: lx, y: ly, vx: ca * 1.5 + (this.rand() - 0.5) * 2, vy: sa * 1.5 + (this.rand() - 0.5) * 2, life: 0.9, max: 0.9, c: [0x4e6234, 0x8a6a2a, 0x6a7a3a][i % 3], size: 3 });
      let alive = true;
      for (const ev of tr.events) {
        this.impact(ev.x, ev.y, ev.m, ev.through, r.a, ev.id);
        // shotgun breach: buckshot into a locked door from close range blows the lock
        if (ev.m === 'door' && r.d.pellets > 1 && r.dist + ev.t < 6) { const dr = this.doors.find((q) => q.id === ev.id); if (dr?.locked) { dr.locked = false; dr.target = dr.open; dr.ang += (dr.open - dr.closed) * 0.5; sfxDoor(true); this.say('Lock blown'); } }
        if (!ev.through) {
          alive = false;
          // a shallow hit on brick, concrete or a car glances off (once)
          if ((ev.m === 'brick' || ev.m === 'car') && r.bounced === 0) {
            const sol = this.near(ev.x, ev.y, 1).find((q) => q.m === ev.m && ev.x >= q.r[0] - 0.02 && ev.x <= q.r[2] + 0.02 && ev.y >= q.r[1] - 0.02 && ev.y <= q.r[3] + 0.02);
            if (sol) {
              const [x0, y0, x1, y1] = sol.r, dl = [ev.x - x0, x1 - ev.x, ev.y - y0, y1 - ev.y], m = dl.indexOf(Math.min(...dl));
              const nx = m === 0 ? -1 : m === 1 ? 1 : 0, ny = m === 2 ? -1 : m === 3 ? 1 : 0, dot = ca * nx + sa * ny;
              if (Math.abs(dot) < 0.34 && this.rand() < 0.65) {
                const rx = ca - 2 * dot * nx, ry = sa - 2 * dot * ny;
                r.a = Math.atan2(ry, rx) + (this.rand() - 0.5) * 0.15; r.x = ev.x + nx * 0.03; r.y = ev.y + ny * 0.03; r.e *= 0.45; r.bounced = 1; r.dist += ev.t;
                this.spark(ev.x, ev.y, r.a, 5); sfxImpact('ricochet', Math.hypot(ev.x - this.x, ev.y - this.y)); keep.push(r);
              }
            }
          }
          break;
        }
      }
      if (!alive) continue;
      if (tr.hit) {
        const hx = r.x + ca * tr.hit.t, hy = r.y + sa * tr.hit.t, dd = r.dist + tr.hit.t, dmg = r.e * tr.hit.energy * r.d.damage * (r.g ? r.g.falloff(dd) : this.falloff(r.d, dd));
        if (r.by) {
          const by = r.by;
          if (tr.hit.target.id === 'player') this.takeHit(dmg * (r.d.pellets > 1 ? 0.55 : 0.78), `${by.role} · ${r.d.name}`);
          else { const o = this.foes.find((q) => q.a.id === tr.hit!.target.id); if (o) this.hurtFoeBy(o, dmg, by); }
          continue;
        }
        if (tr.hit.target.id.startsWith('an:')) {
          sfxFlesh(); this.bleedFx(hx, hy, r.a, 4);
          const k = this.wild?.hurt(tr.hit.target.id, dmg, r.a); if (k) this.addCarcass(k.sp as keyof typeof CARCASS, k.x, k.y);
        } else {
          const f = this.foes.find((q) => q.a.id === tr.hit!.target.id);
          if (f) { this.hitsDone++; this.hurtFoe(f, dmg, hx, hy, r.a, false, r.d.pen, dropAt(dd) > r.h0 * 0.45); }
        }
        continue;
      }
      if (groundAt >= 0 || r.dist + step >= 460) { this.impact(r.x + ca * end, r.y + sa * end, 'ground', false, r.a); continue; }
      r.x += ca * step; r.y += sa * step; r.dist += step;
      for (const ev of tr.events) r.e *= ev.m === 'foliage' ? 0.95 : 0.7;
      keep.push(r);
    }
    this.rounds = keep;
  }

  // ------------------------------------------------------------------ 0.6.5: melee and kicking doors
  private melee() {
    if (this.meleeT >= 0 || this.swapT > 0 || this.using || this.clamb || this.over || this.paused || this.hm.open) return;
    const s = this.kit.equip.melee;
    this.meleeDef = s && !specialEquipped(this.kit) ? item(s.id).melee! : { dmg: 14, time: 0.45, reach: 1.1 };   // no blade: a rifle-butt / fist
    this.meleeT = 0; this.meleeHit = false; this.throwAnim = 9; this.pick = null; sfxToss();
    this.act = this.lockedDoorAhead() ? { seq: ['kick1', 'kick2', 'kick3'], legs: ['kickleg1', 'kickleg2', 'kickleg3'], t: 0, dur: this.meleeDef.time } : null;
  }
  private meleeStrike() {
    const md = this.meleeDef, armed = !!this.kit.equip.melee && !specialEquipped(this.kit);
    // a locked door right in front of you: kick it
    for (const d of this.doors) {
      if (d.lv !== this.lv || !d.locked) continue;
      const [mx, my] = this.doorMid(d), dd = Math.hypot(this.x - mx, this.y - my);
      if (dd < 1.3 && Math.abs(wrapAngle(Math.atan2(my - this.y, mx - this.x) - this.facing)) < 0.9) {
        d.kicks = (d.kicks ?? 0) + 1; sfxImpact('door', 0); this.cameras.main.shake(90, 0.004 * settings.shake); this.enemiesHear(mx, my, 25, 'step'); this.cue(mx, my, 'door');
        if (this.rand() < (md.dmg > 60 ? 0.4 : 0.25) || d.kicks >= 4) { d.locked = false; d.target = d.open; d.ang += (d.open - d.closed) * 0.4; sfxDoor(true); this.say('Door kicked in'); }
        else this.say(`Locked · kick ${d.kicks}`);
        return;
      }
    }
    for (const f of this.foes) {
      if (!f.a.alive || f.a.lv !== this.lv) continue;
      const dx = f.a.x - this.x, dy = f.a.y - this.y, dd = Math.hypot(dx, dy);
      if (dd > md.reach || Math.abs(wrapAngle(Math.atan2(dy, dx) - this.facing)) > 0.95) continue;
      // from behind, on someone who hasn't seen you: a takedown
      const behind = Math.abs(wrapAngle(Math.atan2(-dy, -dx) - f.a.facing)) > 1.9, unaware = f.a.aware < 1 && f.a.state !== 'combat';
      const dmg = armed && behind && unaware ? 999 : md.dmg;
      this.hurtFoe(f, dmg, f.a.x, f.a.y, this.facing, true); this.enemiesHear(this.x, this.y, 5, 'step'); this.hitsDone++;
      if (dmg === 999) this.say('Takedown');
      return;
    }
  }

  // ------------------------------------------------------------------ 0.6.5: clambering over low walls, fences, sandbags, broken windows
  /** Would an enemy stepping this way walk into a low wall it can climb? Returns the climb (start, landing) or null. */
  private foeClamber(x: number, y: number, dir: number): { x0: number; y0: number; x1: number; y1: number } | null {
    const ca = Math.cos(dir), sa = Math.sin(dir), near = this.nearLv(x, y, 3.5, 0), low = near.filter((q) => q.m === 'low');
    if (!low.length) return null;
    let t0 = Infinity; for (const q of low) { const h = rayRect(x, y, ca, sa, q.r); if (h && h[0] < 0.45 && h[1] > 0) t0 = Math.min(t0, Math.max(0, h[0])); }
    if (t0 === Infinity) return null;
    const inLow = (px: number, py: number) => low.some((q) => px > q.r[0] - 0.27 && px < q.r[2] + 0.27 && py > q.r[1] - 0.27 && py < q.r[3] + 0.27);
    let land = -1; for (let t = t0 + 0.1; t < t0 + 2.4; t += 0.1) if (!inLow(x + ca * t, y + sa * t)) { land = t + 0.05; break; }
    if (land < 0) return null;
    const x1 = x + ca * land, y1 = y + sa * land;
    if (traceShot(near.filter((q) => q.m !== 'low' && q.m !== 'foliage'), [], x, y, dir, land + 0.3, 0).events.length || this.ground.blocked(x1, y1)) return null;
    return { x0: x, y0: y, x1, y1 };
  }
  private tryClamber() {
    if (this.clamb || this.over || this.paused || this.hm.open || this.stance === 'prone' || this.using) return;
    const dir = Math.hypot(this.vx, this.vy) > 0.4 ? Math.atan2(this.vy, this.vx) : this.facing, ca = Math.cos(dir), sa = Math.sin(dir);
    const near = this.near(this.x, this.y, 4), low = near.filter((q) => q.m === 'low');
    let t0 = Infinity; for (const q of low) { const h = rayRect(this.x, this.y, ca, sa, q.r); if (h && h[0] < 1.1 && h[1] > 0) t0 = Math.min(t0, Math.max(0, h[0])); }
    if (t0 === Infinity) return this.say('Nothing to climb here');
    const inLow = (x: number, y: number) => low.some((q) => x > q.r[0] - 0.27 && x < q.r[2] + 0.27 && y > q.r[1] - 0.27 && y < q.r[3] + 0.27);
    let land = -1;
    for (let t = t0 + 0.1; t < t0 + 2.2; t += 0.1) if (!inLow(this.x + ca * t, this.y + sa * t)) { land = t + 0.05; break; }
    if (land < 0) return this.say('Too wide to climb');
    const tall = traceShot(near.filter((q) => q.m !== 'low' && q.m !== 'foliage'), [], this.x, this.y, dir, land + 0.3, 0);
    const x1 = this.x + ca * land, y1 = this.y + sa * land;
    if (tall.events.length || (this.lv === 0 && this.ground.blocked(x1, y1))) return this.say('No room on the other side');
    if (this.stance !== 'stand') this.setStance('stand');
    this.clamb = { x0: this.x, y0: this.y, x1, y1, t: 0 }; this.cancelMed(); this.pick = null; this.ads = 0;
    sfxRustle(true); this.enemiesHear(this.x, this.y, 6, 'step');
  }
  /** The footstep sound under you. */
  private surfaceAt(): string { const m = this.lv === 0 ? this.ground.mat(this.x, this.y) : 'f_wood'; return SURFACE[m] ?? (m.startsWith('f_') ? 'wood' : 'grass'); }
  /** 0.6.5: noise and visibility meters, the pinned extract on the compass, first-raid tips. */
  private qolHud(speed: number, running: boolean) {
    const surf = this.surfaceAt(), loudSurf = surf === 'water' ? 1.4 : surf === 'gravel' ? 1.2 : 1;
    let noise = running ? 1 : speed < 0.2 ? 0 : this.stance === 'prone' ? 0.1 : this.quiet ? 0.15 : this.stance === 'crouch' ? 0.25 : 0.45;
    noise = Math.min(1, noise * loudSurf * (1 + this.bur * 0.4) + (this.inPlant && PLANT[this.inPlant.k].tall && speed > 0.2 ? 0.15 : 0));
    if (this.elapsed - this.lastShot < 0.6) noise = this.gun.def.suppressed ? Math.max(noise, 0.5) : 1;
    const lit = this.light === 'day' ? 1 : this.light === 'dusk' ? 0.6 : 0.3;
    let seen = lit * (this.stance === 'prone' ? 0.35 : this.stance === 'crouch' ? 0.65 : 1) * (this.inPlant && PLANT[this.inPlant.k].tall ? 0.5 : 1) + (speed > 0.3 ? 0.15 : 0);
    if (this.torch && this.cond.torch > 0) seen = Math.max(seen, this.light === 'day' ? seen : 0.95);
    if (this.gun.def.laser && this.laserOn && this.light !== 'day') seen += 0.2;
    this.hud.sense(noise, Math.min(1, seen));
    const nm = pinnedExtract(), ex = nm ? this.L.extracts.find((e) => e.name === nm) : undefined;
    if (ex) { const cx = (ex.r[0] + ex.r[2]) / 2, cy = (ex.r[1] + ex.r[3]) / 2; const rel = wrapAngle(Math.atan2(cy - this.y, cx - this.x) - this.facing) / D2R; this.hud.pin(rel, ex.name.toUpperCase(), Math.hypot(cx - this.x, cy - this.y)); } else this.hud.pin(null);
    if (this.tipsOn) {
      const TIPS = ['First raid: WASD moves, the mouse aims. Right-click to aim down sights, click to fire.', 'Your extracts are listed top left. Press M for the map; click an extract there to pin it to your compass.',
        'Crouch (C) or hold Alt to move quietly. The NOISE and SEEN bars under your stance show how exposed you are.', 'F opens doors and loot. Tab is your inventory: hover an item for details, right-click for more.',
        'Hurt? Tab → Health. Bleeding needs a bandage (4); a heavy bleed needs a tourniquet.', 'Space climbs low walls and fences. V is melee: it also kicks in locked doors.', ''];
      const i = Math.floor(this.elapsed / 8); if (i !== this.tipI) { this.tipI = i; this.hud.tip(TIPS[Math.min(i, TIPS.length - 1)] ?? ''); if (i >= TIPS.length - 1) this.tipsOn = false; }
    }
  }
  private closeLoot() { this.looting = null; this.searchT = -1; }
  /** The pile at your feet (made on demand when you drop something). */
  private groundPile() {
    let g = this.loots.find((l) => l.kind === 'ground' && Math.hypot(l.x - this.x, l.y - this.y) < 1);
    if (!g) { g = { name: 'Ground', kind: 'ground', items: [], x: this.x, y: this.y, lv: this.lv }; this.loots.push(g); this.decals.fillStyle(0x4a4236, 1).fillRoundedRect(this.x * PPM - 14, this.y * PPM - 10, 28, 20, 5); }
    return g;
  }

  private bur = 0;
  private say(t: string) { this.note = t; this.noteT = 2.5; this.hudDirty = true; }
  private setStance(s: Stance) {
    if (s === this.stance) return;
    this.stanceT = s === 'prone' || this.stance === 'prone' ? 0.8 : 0.25; this.stanceFrom = this.stance;
    this.stance = s; this.hud.stance(s === 'stand' ? 'STAND' : s === 'crouch' ? 'CROUCH' : 'PRONE'); this.updateSprite();
  }
  private swapTo(i: number) {
    if (i === this.gi || this.swapT > 0) return;
    if (!this.guns[i]) return this.say(i === 1 ? 'No sidearm' : 'No primary');
    this.cancelMed(); this.gi = i; this.swapT = i === 1 ? 0.45 : 0.7; sfxReload('mode'); this.updateSprite(); this.hudDirty = true;
  }
  private updateSprite() {
    const hasNv = kitStacks(this.kit).some((st) => !!item(st.id).nv);
    composeSheets(this, 'pl', layersFor('op', this.kit.equip, this.gunId(), { nv: hasNv ? (this.nv === 'off' ? 'nvu' : 'nvd') : null, props: true }), true);
  }
  // ------------------------------------------------------------------ 0.6.8: action animations (frames from tools/anim.py)
  private act: { seq: UpperFrame[]; legs?: string[]; t: number; dur: number } | null = null;
  private stanceFrom: Stance = 'stand'; private prevNv = 'off'; private shotSeen = -9; private blockT = 0;
  private playAct(seq: UpperFrame[], dur: number, legs?: string[]) { this.act = { seq, legs, t: 0, dur }; }
  /** A locked door close in front: V kicks it instead of swinging. */
  private lockedDoorAhead() {
    return this.doors.some((d) => {
      if (d.lv !== this.lv || !d.locked) return false;
      const [mx, my] = this.doorMid(d);
      return Math.hypot(this.x - mx, this.y - my) < 1.3 && Math.abs(wrapAngle(Math.atan2(my - this.y, mx - this.x) - this.facing)) < 0.9;
    });
  }
  /** Pick the frame to show: a whole-body frame, the upper body, and (rarely) a legs override. */
  private pickFrame(dt: number, menu: boolean): { up: UpperFrame; full: FullFrame | null; fullAng?: number; legFrame: string | null } {
    const gr = this.gun, loop = (fr: UpperFrame[], hz: number) => fr[Math.floor(this.elapsed * hz) % fr.length];
    const step = <T,>(fr: T[], k: number) => fr[Math.min(fr.length - 1, Math.max(0, Math.floor(k * fr.length)))];
    let legFrame: string | null = null;
    if (this.act) { this.act.t += dt; if (this.act.t >= this.act.dur) this.act = null; }
    this.blockT = this.blocked ? Math.min(1, this.blockT + dt * 5) : Math.max(0, this.blockT - dt * 5);
    // whole body: clambering, going down to prone or getting up
    if (this.clamb) return { up: 'idle', full: step(['clamber1', 'clamber2', 'clamber3', 'clamber4'] as FullFrame[], Math.min(0.999, this.clamb.t)), fullAng: Math.atan2(this.clamb.y1 - this.clamb.y0, this.clamb.x1 - this.clamb.x0), legFrame };
    if (this.stanceT > 0 && (this.stance === 'prone' || this.stanceFrom === 'prone')) {
      const k = 1 - this.stanceT / 0.8, seq: FullFrame[] = ['down1', 'down2', 'down3'];
      return { up: 'idle', full: step(this.stance === 'prone' ? seq : [...seq].reverse(), k), legFrame };
    }
    let up: UpperFrame = 'idle';
    if (this.stanceT > 0) { up = 'half'; legFrame = 'halfleg'; }
    if (this.flinchT > 0) up = 'flinch';
    else if (this.meleeT >= 0) {
      const k = Math.min(0.999, this.meleeT / this.meleeDef.time), id = this.kit.equip.melee && !specialEquipped(this.kit) ? this.kit.equip.melee.id : '';
      if (this.act?.legs) { up = step(this.act.seq, k); legFrame = step(this.act.legs, k); }
      else up = step((id === 'hatchet' ? ['hatchet1', 'hatchet2', 'hatchet3', 'hatchet4'] : id ? ['knife1', 'knife2', 'knife3', 'knife4'] : ['butt1', 'butt2', 'butt3']) as UpperFrame[], k);
    }
    else if (this.gHeld >= 0) up = 'th1';
    else if (this.throwAnim < 0.12) up = 'th2';
    else if (this.throwAnim < 0.45) up = 'th3';
    else if (this.swapT > 0) up = step(['swap2', 'swap3', 'swap1'] as UpperFrame[], 1 - this.swapT / (this.gi === 1 ? 0.45 : 0.7));
    else if (this.using || (menu && this.hm.holding)) up = loop(['med1', 'med2'], 2.5);
    else if (gr.reloading) up = reloadFrame(gr.def.perShell ? (gr.shellTimer / gr.def.perShell) : 1 - gr.reloadLeft / this.reloadTotal, !!gr.def.perShell);
    else if (this.pick) up = loop(['pick1', 'pick2', 'pick3', 'pick2'], 5);
    else if (this.searchT >= 0 || (this.looting && this.hm.open)) up = loop(['search1', 'search2', 'search3', 'search4'], 3);
    else if (this.act) up = step(this.act.seq, this.act.t / this.act.dur);
    else if (this.blockT > 0) up = step(['wall1', 'wall2', 'wall3'] as UpperFrame[], Math.min(0.999, this.blockT));
    else if (this.extracting) up = this.extractT < 1.6 ? loop(['radio1', 'radio2'], 2) : loop(['wave1', 'wave2', 'wave1', 'idle'], 3);
    else if (this.doorT > 0) up = 'door';
    return { up, full: null, legFrame };
  }
  private doorMid(d: Door): Pt { return [d.hx + Math.cos(d.closed) * d.len / 2, d.hy + Math.sin(d.closed) * d.len / 2]; }
  private interact() {
    let best: Door | null = null, bd = 1.4;
    const lt0 = this.nearLoot(); if (lt0 && Math.hypot(this.x - lt0.x, this.y - lt0.y) < 1.0) return this.openLoot(lt0);
    const st = this.stairHere(); if (st) return this.changeLevel(st.to);
    const ex = this.L.extracts.find((e) => inRect(this.x, this.y, [e.r[0] - 3, e.r[1] - 3, e.r[2] + 3, e.r[3] + 3]));
    const inEx = this.L.extracts.find((e) => inRect(this.x, this.y, e.r));
    if (inEx && !this.extracting && !this.extractBlocked(inEx)) { this.extracting = true; this.extractT = 0; sfxClick(); this.say('Extracting · stay in the zone'); return; }
    if (ex && ex.rule === 'holdout' && this.heliT < 0) { this.heliT = ex.hold ?? 120; this.say('Helicopter called · hold the FOB'); this.enemiesHear(this.x, this.y, 200, 'shot'); this.raiseHeat(2); return; }
    for (const d of this.doors) {
      if (d.lv !== this.lv) continue; const [mx, my] = this.doorMid(d), dd = Math.hypot(this.x - mx, this.y - my); if (dd < bd) { bd = dd; best = d; } }
    if (best?.locked) {
      if (kitCount(this.kit, 'lockpick') > 0) { this.pick = { d: best, t: 0 }; this.say('Picking the lock · keep still'); sfxClick(); }
      else { this.say('Locked · V to kick it in, or blast the lock with a shotgun'); sfxClunk(0, 0); }
      return;
    }
    if (best) {
      const isOpen = Math.abs(wrapAngle(best.target - best.closed)) > 0.1;
      best.target = isOpen ? best.closed : best.open; sfxDoor(!isOpen); this.doorT = 0.45; this.bus.emit('door', { id: best.id, open: !isOpen });
      this.enemiesHear(best.hx, best.hy, 6, 'step'); return;
    }
    const lt = this.nearLoot(); if (lt) this.openLoot(lt);
  }
  /** Where the animals start: crows on open fields, geese on the river gravel bars, deer in the brush, strays near houses. */
  private makeWildlife() {
    const L = this.L, r = makeRng(Date.now() & 0xffff), pick = (want: string[], n: number) => {
      const out: [number, number][] = [];
      for (let i = 0; i < n * 30 && out.length < n; i++) { const x = 20 + r() * (L.w - 40), y = 20 + r() * (L.h - 40); if (want.includes(this.ground.mat(x, y))) out.push([x, y]); }
      return out;
    };
    const bramble = (L.plants as [number, number, number, number][]).filter((p) => L.plantNames[p[0]] === 'bramble'), brush: [number, number][] = [];
    for (let i = 0; i < 24 && bramble.length; i++) { const p = bramble[Math.floor(r() * bramble.length)]; brush.push([p[1] / 10 + 2, p[2] / 10 + 2]); }
    const k = L.wildlife ?? 1, n = (x: number) => Math.round(x * k);
    return new Wildlife(this, L.w, L.h, (x, y) => !this.ground.blocked(x, y), r, {
      open: pick(['stubble', 'plowed', 'cured', 'pasture'], n(40)), river: [[182, 255], [115, 450], [183, 690], [110, 880], [165, 175]].filter(() => r() < 0.8 * k) as [number, number][],
      brush: brush.slice(0, n(20)), town: [[700, 455], [860, 610], [1255, 200], [300, 662]].slice(0, Math.max(1, n(4))) as [number, number][],
      rabbits: pick(['tall', 'cured', 'pasture', 'leaf'], n(60)),
    });
  }
  /** A sound you heard: an arrow at the screen edge if it's off screen, a ring on the map for gunfire and booms. */
  private cue(x: number, y: number, kind: string) {
    if (Math.hypot(x - this.x, y - this.y) > 260) return;
    this.cuesL.push({ x, y, kind, t: this.elapsed }); if (this.cuesL.length > 12) this.cuesL.shift();
    if (kind === 'shots' || kind === 'boom' || kind === 'birds') this.map.hear(x, y, this.elapsed, kind === 'birds' ? 'birds' : 'shots');
  }
  private drawCues() {
    const cam = this.cameras.main, v = cam.worldView, html: string[] = [], W = innerWidth, H = innerHeight;
    this.cuesL = this.cuesL.filter((c) => this.elapsed - c.t < 1.8);
    for (const c of this.cuesL) {
      const px = c.x * PPM, py = c.y * PPM; if (px > v.x && px < v.right && py > v.y && py < v.bottom) continue;   // on screen: you can see it
      const a = Math.atan2(py - v.centerY, px - v.centerX), rx = W / 2 - 70, ry = H / 2 - 60;
      const k = Math.min(rx / Math.abs(Math.cos(a) || 1e-6), ry / Math.abs(Math.sin(a) || 1e-6));
      const sx = W / 2 + Math.cos(a) * k, sy = H / 2 + Math.sin(a) * k, al = 1 - (this.elapsed - c.t) / 1.8, d = Math.round(Math.hypot(c.x - this.x, c.y - this.y));
      html.push(`<i class="${c.kind}" style="left:${sx}px;top:${sy}px;opacity:${al.toFixed(2)}">${c.kind.toUpperCase()} · ${d} m</i>`);
    }
    this.cueEl.innerHTML = html.join('');
  }
  /** Heat: noise, kills and time draw the nearest idle squad toward you. */
  private raiseHeat(n: number, x = this.x, y = this.y) {
    const before = this.heat; this.heat = Math.min(5, this.heat + n); this.hud.heat(this.heat);
    if (this.heat <= before) return;
    const idle = this.squads.filter((sq) => sq.fac === 'coalition' && !sq.busy).map((sq) => ({ sq, lead: this.foes.find((f) => f.a.squad === sq.id && f.a.alive) })).filter((q) => q.lead && q.lead.a.state !== 'combat')
      .map((q) => ({ ...q, d: Math.hypot(q.lead!.a.x - x, q.lead!.a.y - y) })).filter((q) => q.d < 120 + this.heat * 60).sort((a, b) => a.d - b.d)[0];
    if (idle) for (const f of this.foes) if (f.a.squad === idle.sq.id && f.a.alive) hear(f.a, idle.sq, x + (this.rand() - 0.5) * 20, y + (this.rand() - 0.5) * 20, 'shot', this.aiWorld(f.a.x, f.a.y));
  }
  private stairHere() {
    return this.L.stairs.find((s) => s.lv === this.lv && inRect(this.x, this.y, [s.r[0] - 0.4, s.r[1] - 0.4, s.r[2] + 0.4, s.r[3] + 0.4])
      && !!this.L.buildings.find((b) => b.id === s.b)?.floors.some((f) => f.lv === s.to));     // only stairs that lead to a floor we've built
  }
  private togglePause() {
    if (this.over) return;
    this.paused = !this.paused;
    const ui = document.getElementById('ui')!;
    if (this.paused) {
      const p = document.createElement('div'); p.className = 'pause screen'; p.id = 'pause'; p.style.background = 'rgba(5,6,7,.6)';
      p.innerHTML = '<nav><button type="button" data-a="resume">RESUME</button><button type="button" data-a="settings">SETTINGS</button><button type="button" data-a="save">SAVE &amp; QUIT</button><button type="button" data-a="quit">LEAVE RAID</button></nav><p class="pause-note">Save &amp; quit keeps your kit, health and place; Deploy picks up where you left off.</p>';
      p.addEventListener('click', (e) => {
        const a = (e.target as HTMLElement).dataset.a; if (a === 'resume') this.togglePause(); if (a === 'quit') { this.togglePause(); this.end('quit'); }
        if (a === 'save') { this.togglePause(); if (this.lv !== 0) { this.say('Go back outside to save'); return; } this.end('saved'); }
        if (a === 'settings') { this.input.keyboard!.enabled = false; void openSettings().then(() => { this.input.keyboard!.enabled = true; this.input.keyboard!.resetKeys(); (p.querySelector('button') as HTMLButtonElement).focus(); }); }
      });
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
    this.bus.emit('boom', { x: n.x, y: n.y, kind: n.kind }); if (n.kind !== 'smoke') this.cue(n.x, n.y, 'boom');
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
    if (this.clamb || this.meleeT >= 0) return;
    if (this.blocked) { if (!this.triggerWas) this.say('Barrel blocked · back off the wall'); return; }
    this.pick = null;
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
    if (this.shots % 15 === 0) this.raiseHeat(1);
    const targets: Target[] = this.foes.filter((f) => f.a.alive && f.a.lv === this.lv).map((f) => ({ id: f.a.id, x: f.a.x, y: f.a.y, r: 0.28, lowCover: f.a.stance === 'crouch' }));
    if (this.wild && this.lv === 0) targets.push(...this.wild.targets(mx, my));
    const h0 = this.stance === 'prone' ? 0.3 : this.stance === 'crouch' ? 0.95 : 1.4;
    for (const off of offs) {
      const a = this.facing + off;
      this.rounds.push({ x: mx, y: my, a, v: d.vel ?? 800, dist: 0, e: 1, d, g, h0, bounced: 0 });
      // near misses rattle them
      for (const f of this.foes) if (f.a.alive && f.a.lv === this.lv) {
        const t = (f.a.x - mx) * Math.cos(a) + (f.a.y - my) * Math.sin(a);
        if (t > 0 && t < 150 && Math.abs(-(f.a.x - mx) * Math.sin(a) + (f.a.y - my) * Math.cos(a)) < 1.5 && Math.abs(-(f.a.x - mx) * Math.sin(a) + (f.a.y - my) * Math.cos(a)) > 0.3) { hear(f.a, this.squadOf(f.a), mx, my, 'shot', this.aiWorld(f.a.x, f.a.y, f.a.lv)); f.supp = 1.8; f.a.cool = Math.max(f.a.cool, 0.4); if (f.fac === 'militia' && t < 40) this.provoked = true; }
      }
    }
    void targets;
    // brass (or a red shell after the pump) flies out to the right and lands
    const ea = this.facing + 1.6 + (this.rand() - 0.5) * 0.6, es = 2.2 + this.rand() * 1.6;
    this.casings.push({ x: this.x + Math.cos(this.facing) * 0.3, y: this.y + Math.sin(this.facing) * 0.3, vx: Math.cos(ea) * es, vy: Math.sin(ea) * es, t: 0.35, c: d.pellets > 1 ? 0x9a2a20 : 0xc4a048, delay: d.pellets > 1 ? 0.3 : 0 });
    this.startCombat();
  }
  private hurtFoe(f: Foe, dmg: number, hx: number, hy: number, a: number, blast: boolean, pen = 0.7, low = false) {
    const r = this.rand(), zone = low ? 'limb' : r < 0.07 ? 'head' : r < 0.5 ? 'thorax' : r < 0.62 ? 'stomach' : 'limb';
    let dealt = blast ? dmg : dmg * (zone === 'head' ? 3 : zone === 'limb' ? 0.65 : 1);
    const fcls = f.kit.equip.armor ? item(f.kit.equip.armor.id).armor!.cls : 0, hcls = f.kit.equip.helmet ? item(f.kit.equip.helmet.id).armor!.cls : 0;
    if (!blast && zone === 'thorax' && this.rand() < PLATE[fcls] * (pen < 0.8 ? 1 : 0.45)) dealt = 6;   // their plate
    if (!blast && zone === 'head' && this.rand() < PLATE[hcls] * 0.7) dealt *= 0.15;                      // their helmet
    f.a.hp -= dealt; f.a.aware = Math.max(f.a.aware, 1); if (f.fac === 'militia' && !blast) this.provoked = true;
    f.flinch = 0.22; f.a.cool = Math.max(f.a.cool, 0.3);                         // knocked off aim for a moment
    const kb = Math.min(0.35, dealt / 120); [f.a.x, f.a.y] = this.collide(f.a.x + Math.cos(a) * kb, f.a.y + Math.sin(a) * kb, 0.24);
    if (f.a.state !== 'combat') hear(f.a, this.squadOf(f.a), this.x, this.y, 'shot', this.aiWorld(f.a.x, f.a.y, f.a.lv));
    sfxFlesh(); this.bleedFx(hx, hy, a, dealt > 10 ? 10 : 3);
    if (f.a.hp <= 0 && f.a.alive) {
      f.a.alive = false; f.a.state = 'dead'; this.kills++; this.raiseHeat(1, f.a.x, f.a.y);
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
    const w = this.windows[id]; if (w.broken) return; w.broken = true; this.rebuildSolids(true);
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
  /** The doorway a door fills, opened in the path grid (trimmed along the door, a little in front and behind). */
  private doorGap(d: { hx: number; hy: number; len: number; closed: number }): Rect {
    const ex = d.hx + Math.cos(d.closed) * d.len, ey = d.hy + Math.sin(d.closed) * d.len, hz = Math.abs(ex - d.hx) > Math.abs(ey - d.hy), al = 0.12, pe = 0.45;
    return hz ? [Math.min(d.hx, ex) + al, Math.min(d.hy, ey) - pe, Math.max(d.hx, ex) - al, Math.max(d.hy, ey) + pe] : [Math.min(d.hx, ex) - pe, Math.min(d.hy, ey) + al, Math.max(d.hx, ex) + pe, Math.max(d.hy, ey) - al];
  }
  private post!: Post; private lightRes = 0;
  /** Settings → Video applied live: plants, wind, tree shadows, lighting detail and the screen effects. */
  private applyGfx() {
    this.stream.density = settings.plants; this.stream.windOn = settings.wind; this.stream.setShadows(settings.treeShadows);
    if (this.lightRes !== settings.lightRes) { this.lightRes = settings.lightRes; setLightRes(settings.lightRes); this.lit?.resize(); }
    this.post?.apply();
  }
  private squadOf(a: Agent) { return this.squads.find((s) => s.id === a.squad)!; }
  /** 0.6.8: about a third of Coalition soldiers wear night vision after dark (no flashlight; IR illuminator instead). */
  private coNv() { return this.light === 'night' && this.rand() < 0.35; }
  private addFoe(fac: Fac, a: Agent, kit: Foe['kit'], key: string, gun: string, role: string, nv = false) {
    const torch = this.light === 'night' && fac !== 'drifter' && !nv;
    this.foes.push({ nv, fac, gun, role, torch, tgt: null, scanT: 0, watch: 0, aimT: 0, closeT: 0, stairTo: null, prev: 'patrol', kit, key, a, s: new Rig(this, `${key}_legs`, `${key}_up`, `${key}_prone`, 10).setAlpha(0),
      vis: 0, stepAcc: 0, blind: 0, inside: -1, ox: a.x, oy: a.y, supp: 0, flinch: 0, throwT: 9, px: a.x, py: a.y, vx: 0, vy: 0, dead: false });
  }
  /** Militia cells, Drifter crews and (most raids) one Coalition group going about its business. */
  private spawnFactions() {
    const r = this.rand, L = this.L, far = (x: number, y: number, d: number) => Math.hypot(x - this.x, y - this.y) > d;
    const spot = (x: number, y: number, rad = 10) => this.nav.nearest(x + (r() - 0.5) * rad, y + (r() - 0.5) * rad, 8);
    const coPosts = L.squads.map((q) => q.post);
    const make = (fac: Fac, id: string, post: Pt, route: Pt[], n: number, extra: Partial<Squad> = {}) => {
      const sq = Object.assign(makeSquad(id, route, fac), extra); sq.flankSide = r() < 0.5 ? 1 : -1; this.squads.push(sq);
      for (let i = 0; i < n; i++) {
        const p = spot(post[0], post[1], 5) ?? post, a = armAgent(makeAgent(`${id}${i}`, id, (['point', 'flank', 'cover'] as Role[])[i % 3], p[0], p[1], r() * 360), i + (fac === 'drifter' ? 1 : 0)), key = `${fac.slice(0, 2)}_${a.id}`;
        if (fac === 'coalition') { const fk = coalitionKit((Date.now() + i * 977 + id.length * 31) & 0xffff), nv = this.coNv(); composeSheets(this, key, layersFor('co', fk.equip, 'sv47', { nv: nv ? 'nvd' : null })); this.addFoe(fac, a, fk as Foe['kit'], key, 'sv47', 'Coalition rifleman', nv); }
        else { const m = rollMember(fac, i, (Date.now() + i * 31 + id.length) & 0xffff); composeSheets(this, key, m.layers); this.addFoe(fac, a, { equip: m.equip, items: m.items }, key, m.gun, m.role); if (fac === 'drifter') a.grenades = 0; }
      }
    };
    // Militia: two cells holding rural ground away from the Coalition, walking a short loop around it
    const rural = L.zones.filter((z) => /farm|Hop|orchard|Orchard|Winery|kiln|Grange|Lumber|bridge|Park/i.test(z.name)).map((z) => [(z.rect[0] + z.rect[2]) / 2, (z.rect[1] + z.rect[3]) / 2] as Pt)
      .filter((p) => far(p[0], p[1], 220) && coPosts.every((c) => Math.hypot(c[0] - p[0], c[1] - p[1]) > 120));
    for (let k = 0; k < 2 && rural.length; k++) {
      const p0 = rural.splice(Math.floor(r() * rural.length), 1)[0], post = spot(p0[0], p0[1], 20); if (!post) continue;
      const route = [post, ...[0, 1, 2].map((j) => spot(post[0] + Math.cos(j * 2.1 + r()) * 35, post[1] + Math.sin(j * 2.1 + r()) * 35, 10)).filter(Boolean) as Pt[]];
      make('militia', `MIL${k}`, post, route, 3, { post, sentry: this.light === 'night' });
    }
    // Drifters: crews of 2–3 that come in from an edge, go through containers on the way, then leave by an exit
    const boxes = this.loots.filter((l) => l.kind === 'container' && !(l.lv ?? 0));
    for (let k = 0; k < 2 + (r() < 0.4 ? 1 : 0); k++) {
      const st = L.spawns.filter((p) => far(p[0], p[1], 260)); if (!st.length) break;
      const start = st[Math.floor(r() * st.length)], ex = L.extracts[Math.floor(r() * L.extracts.length)], end: Pt = [(ex.r[0] + ex.r[2]) / 2, (ex.r[1] + ex.r[3]) / 2];
      const stops: Pt[] = []; let at: Pt = start; const used = new Set<object>();
      for (let j = 0; j < 6; j++) {
        const toEnd = Math.hypot(end[0] - at[0], end[1] - at[1]);
        const cand = boxes.filter((b) => !used.has(b) && Math.hypot(b.x - at[0], b.y - at[1]) < 110 && Math.hypot(end[0] - b.x, end[1] - b.y) < toEnd - 15)
          .sort((p, q) => Math.hypot(p.x - at[0], p.y - at[1]) - Math.hypot(q.x - at[0], q.y - at[1])).slice(0, 4);
        if (!cand.length) break; const b = cand[Math.floor(r() * cand.length)]; used.add(b);
        const q = this.nav.nearest(b.x, b.y, 3); if (!q) continue; stops.push(q); at = q;
      }
      const e = this.nav.nearest(end[0], end[1], 8); if (!e) continue;
      make('drifter', `DRF${k}`, start, [...stops, e], 2 + (r() < 0.5 ? 1 : 0), { oneWay: true, dwell: 9 });
    }
    // One Coalition group doing busywork in most raids (rare, a chance to watch, sneak past or ambush)
    if (r() < 0.75) {
      const kinds: Busy[] = ['smoke', 'dig', 'supply', 'stroll'], busy = kinds[Math.floor(r() * kinds.length)];
      for (let tries = 0; tries < 40; tries++) {
        const z = L.zones[Math.floor(r() * L.zones.length)], p = spot((z.rect[0] + z.rect[2]) / 2, (z.rect[1] + z.rect[3]) / 2, 30);
        if (!p || !far(p[0], p[1], 180) || this.roofs.some((rf) => inRect(p[0], p[1], rf.inside))) continue;
        const route = busy === 'supply' ? [p, spot(p[0] + (r() - 0.5) * 160, p[1] + (r() - 0.5) * 160, 10) ?? p] : busy === 'stroll' ? [p, ...[0, 1, 2].map((j) => spot(p[0] + Math.cos(j * 2 + r()) * 60, p[1] + Math.sin(j * 2 + r()) * 60, 12)).filter(Boolean) as Pt[]] : [p];
        make('coalition', `BUSY`, p, route, 3, { busy, post: p }); break;
      }
    }
  }
  /** Solids on any floor (yours is kept up to date with doors and broken windows; the others are built on first use). */
  private lvGrids = new Map<number, SolidGrid<Solid>>();
  private nearLv(x: number, y: number, r: number, lv: number) {
    if (lv === this.lv) return this.near(x, y, r);
    let g = this.lvGrids.get(lv);
    if (!g) { g = new SolidGrid<Solid>((this.L.colliders as Collider[]).filter((c) => (c.lv ?? 0) === lv).map((c) => ({ r: c.r, m: c.m, id: c.tree ? 'tree' : c.win } as Solid))); this.lvGrids.set(lv, g); }
    return g.query(x - r, y - r, x + r, y + r);
  }
  /** Upstairs and in basements there's no path grid: soldiers walk room to room in straight lines and slide along walls. */
  private floorNavs = new Map<string, NavLike>();
  private floorAt(x: number, y: number, lv: number): FloorData | null {
    const b = this.L.buildings.find((q) => inRect(x, y, [q.bounds[0] - 1, q.bounds[1] - 1, q.bounds[2] + 1, q.bounds[3] + 1]) && q.floors.some((f) => f.lv === lv));
    return b?.floors.find((f) => f.lv === lv) ?? null;
  }
  private floorNav(x: number, y: number, lv: number): NavLike {
    const b = this.L.buildings.find((q) => inRect(x, y, [q.bounds[0] - 1, q.bounds[1] - 1, q.bounds[2] + 1, q.bounds[3] + 1]) && q.floors.some((f) => f.lv === lv));
    if (!b) return this.nav;
    const k = `${b.id}_${lv}`; let n = this.floorNavs.get(k);
    if (!n) {
      const [x0, y0, x1, y1] = b.bounds, m = 1, inB = (r: Rect) => r[2] > x0 - m && r[0] < x1 + m && r[3] > y0 - m && r[1] < y1 + m;
      const walls = (this.L.colliders as Collider[]).filter((c) => (c.lv ?? 0) === lv && c.m !== 'foliage' && inB(c.r)).map((c) => c.r);
      const gaps = this.doors.filter((d) => d.lv === lv && inB([d.hx, d.hy, d.hx, d.hy])).map((d) => this.doorGap(d));
      // everything outside the building's rooms is off limits up here (there's no floor out there)
      const fl = b.floors.find((f) => f.lv === lv)!, ox = x0 - m, oy = y0 - m, W = x1 - x0 + 2 * m, H = y1 - y0 + 2 * m;
      const outside: Rect[] = [];
      for (let gx = ox; gx < ox + W; gx += 0.25) for (let gy = oy; gy < oy + H; gy += 0.25)
        if (!fl.rooms.some((q) => gx + 0.125 > q[1] && gx + 0.125 < q[1] + q[3] && gy + 0.125 > q[2] && gy + 0.125 < q[2] + q[4])) outside.push([gx, gy, gx + 0.25, gy + 0.25]);
      n = new LocalNav(ox, oy, W, H, [...walls, ...outside], gaps);
      this.floorNavs.set(k, n);
    }
    return n;
  }
  private roomsOf(x: number, y: number, lv: number): Pt[] {
    const fl = this.floorAt(x, y, lv); if (!fl) return [];
    return fl.rooms.map((q) => [q[1] + q[3] / 2, q[2] + q[4] / 2] as Pt).sort((p, q) => Math.hypot(p[0] - x, p[1] - y) - Math.hypot(q[0] - x, q[1] - y)).slice(0, 6);
  }
  private aiWorld(x = this.x, y = this.y, lv = 0): AIWorld { return { nav: lv === 0 ? this.nav : this.floorNav(x, y, lv), solids: this.nearLv(x, y, 75, lv), time: this.elapsed, rand: this.rand }; }
  private enemiesHear(x: number, y: number, radius: number, kind: 'shot' | 'step' | 'glass' | 'boom' | 'animal') {
    for (const f of this.foes) if (f.a.alive && Math.hypot(f.a.x - x, f.a.y - y) < radius * (f.a.lv === this.lv ? 1 : 0.5)) hear(f.a, this.squadOf(f.a), x, y, kind, this.aiWorld(f.a.x, f.a.y, f.a.lv));
  }

  // ------------------------------------------------------------------ damage to you
  private takeHit(dmg: number, by: string, blast = false) {
    if (this.lastHitFrom && this.elapsed - this.lastHitFrom[2] < 0.1 && !blast) this.hud.hitFrom(Math.atan2(this.lastHitFrom[1] - this.y, this.lastHitFrom[0] - this.x));
    const zone = hitZone(this.rand());
    if (this.extracting) { this.extracting = false; this.extractT = 0; this.say('Extraction interrupted'); }
    this.hitFlash = Math.min(0.8, this.hitFlash + (settings.reduceFlash ? 0.25 : 0.55)); this.cameras.main.shake(140, 0.006 * settings.shake);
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

  /** The smallest named area you're standing in (a building beats a street beats the valley). */
  private zoneAt(x: number, y: number) {
    let best: Level['zones'][number] | null = null, ba = Infinity;
    for (const z of this.L.zones) if (inRect(x, y, z.rect)) { const a = (z.rect[2] - z.rect[0]) * (z.rect[3] - z.rect[1]); if (a < ba) { ba = a; best = z; } }
    return best;
  }
  private end(outcome: RaidResult['outcome'], killedBy?: string) {
    if (this.over) return; this.over = true; stopMusic(1500); this.xh.set(0, 0, 0, false, false); this.hm.toggle(false);
    for (const g of this.guns) if (g) this.returnRounds(g);
    this.guns = [null, null];
    const zone = this.zoneAt(this.x, this.y);
    this.onEnd({ outcome, place: zone?.name || 'Willamette Valley',
      time: RAID_SECONDS - Math.max(0, this.left), shots: this.shots, hits: this.hitsDone, kills: this.kills, killedBy, kit: this.kit, extract: outcome === 'extracted' ? this.lastExtract : undefined,
      resume: outcome === 'saved' ? { x: this.x, y: this.y, left: this.left, body: this.body } : undefined });
  }

  // ------------------------------------------------------------------ the frame
  update(_: number, deltaMs: number) {
    if (this.over) return;
    // upstairs and below ground, people and effects draw above that floor's picture
    this.rig.setDepth(this.lv !== 0 ? 26 : 11); this.fxg.setDepth(this.lv !== 0 ? 26.5 : 12);
    this.stream.update(this.cameras.main, this.x, this.y, this.lv); this.post.update(Math.min(0.05, deltaMs / 1000), this.stream.wind);
    if (!this.started) { this.cameras.main.centerOn(this.x * PPM, this.y * PPM); return; }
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
    const sprintKey = settings.sprintToggle ? this.sprintOn : k.SHIFT.isDown; if (!il) this.sprintOn = false;
    this.quiet = k.ALT.isDown && !sprintKey && il > 0;
    if (sprintKey && il > 0 && this.stance === 'crouch') this.setStance('stand');   // sprinting stands you up
    const running = sprintKey && il > 0 && this.stance === 'stand' && this.stam > 0.05 && !legs && !adsWanted && !this.using && !menu;
    if (k.SHIFT.isDown && il > 0 && legs && this.noteT <= 0) this.say('Leg injured · can\'t run');
    if (running) this.lastRun = this.elapsed;
    this.ads += ((adsWanted && !running && this.swapT <= 0 && !this.clamb ? 1 : 0) - this.ads) * Math.min(1, (dt / this.gun.def.adsTime) * 2.2);
    const leanWant = settings.leanToggle ? this.leanDir : (k.E.isDown ? 1 : 0) - (k.Q.isDown ? 1 : 0);
    if (running) this.leanDir = 0;
    this.lean += ((running ? 0 : leanWant) - this.lean) * Math.min(1, dt * 8);

    // --- movement with weight: speed up and slow down over time, never instant
    const base = this.stance === 'prone' ? 0.45 : this.stance === 'crouch' ? 0.9 : running ? 4.3 : this.quiet ? 0.85 : 1.55;
    const gm = this.lv === 0 ? this.ground.mat(this.x, this.y) : 'f_wood';
    const pl = this.lv === 0 ? this.stream.plantAt(this.x, this.y) : null;
    const maxV = base * (this.lv === 0 ? SLOW[gm] ?? 1 : 1) * (pl ? PLANT[pl.k].slow : 1) * this.gun.def.speed * (1 - 0.45 * this.ads) * (legs ? 0.8 : 1) * (1 - 0.12 * pain) * (this.stanceT > 0 ? 0.3 : 1) * (this.using || menu ? 0.5 : 1) * (1 - 0.3 * Math.min(1, this.bur));
    const accel = il ? (running ? 4.5 : 6) : 9;
    this.vx += (ix * maxV - this.vx) * Math.min(1, dt * accel); this.vy += (iy * maxV - this.vy) * Math.min(1, dt * accel);
    this.stam = Phaser.Math.Clamp(this.stam + (running ? -0.11 * (1 + this.bur) : 0.07 * (1 - pain * 0.5) * (b.blood < 50 ? 0.6 : 1)) * dt, 0, 1); this.hud.stamina(this.stam);
    const ox = this.x, oy = this.y;
    if (this.clamb) {
      // ~1 s: hands on the top, swing over, land; you can't shoot or aim meanwhile
      const c = this.clamb; c.t += dt; const u = Math.min(1, c.t / 1.0), e = u * u * (3 - 2 * u);
      this.x = c.x0 + (c.x1 - c.x0) * e; this.y = c.y0 + (c.y1 - c.y0) * e; this.vx = this.vy = 0;
      if (u >= 1) { this.clamb = null; sfxStep(this.surfaceAt(), false); }
    } else [this.x, this.y] = this.collide(this.x + this.vx * dt, this.y + this.vy * dt, this.stance === 'prone' ? 0.3 : 0.24, this.x, this.y);
    const moved = Math.hypot(this.x - ox, this.y - oy), speed = moved / dt;
    this.stepAcc += moved;
    const stride = running ? 1.35 : this.stance === 'prone' ? 0.9 : this.stance === 'crouch' ? 0.6 : 0.8;
    const surf = this.surfaceAt();
    if (this.stepAcc >= stride) {
      this.stepAcc = 0;
      if (this.stance !== 'prone' && !this.quiet) sfxStep(surf, running);
      if (surf === 'water') this.enemiesHear(this.x, this.y, 18, 'step');
      if (pl && PLANT[pl.k].tall) { sfxRustle(running); this.enemiesHear(this.x, this.y, running ? 16 : this.stance === 'prone' ? 4 : 9, 'step'); }
      if (running) cam.shake(110, 0.0028 * settings.shake);
      if (!this.quiet) this.bus.emit('step', { x: this.x, y: this.y, surface: surf, run: running });
    }

    // --- brush: entering thick cover can flush birds (which everyone nearby hears and sees)
    if (pl !== this.inPlant) {
      if (pl && (pl.k === 'bramble' || pl.k === 'bush' || pl.k === 'sapling') && !this.flushed.has(pl) && this.rand() < (running ? 0.3 : 0.1)) {
        this.flushed.add(pl); sfxFlush(); this.enemiesHear(this.x, this.y, 45, 'animal');
        for (let i = 0; i < 6; i++) { const a = this.rand() * 6.28, sp = 5 + this.rand() * 4; this.particles.push({ x: pl.x, y: pl.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1.6, max: 1.6, c: 0x1c1c20, size: 5 }); }
      }
      this.inPlant = pl;
    }
    this.stream.animatePlants(dt, [[this.x, this.y, speed], ...this.foes.filter((f) => f.a.alive && Math.abs(f.a.x - this.x) < 40).map((f) => [f.a.x, f.a.y, Math.hypot(f.vx, f.vy)] as [number, number, number])], this.x, this.y);

    // --- aim: the body turns toward the cursor at a limited rate (heavier guns turn slower)
    if (!menu) this.aim = Math.atan2(p.worldY / PPM - this.y, p.worldX / PPM - this.x);
    const turn = 520 * D2R * this.gun.def.turn * (1 - 0.35 * this.ads) * (this.stance === 'prone' ? 0.45 : 1) * dt;
    this.facing += Phaser.Math.Clamp(wrapAngle(this.aim - this.facing), -turn, turn);
    const sway = (this.stam < 0.3 ? 2 : 1) * (armsHurt(b) ? 1.25 : 1) * (1 + pain * 0.8) * (1 - 0.6 * this.ads) * 0.006;
    this.facing += Math.sin(this.elapsed * 1.3) * sway * dt * 6;
    this.kick = Math.max(0, this.kick - dt * 60);
    const [vx0, vy0] = this.viewOrigin();
    { const bt = traceShot(this.near(vx0, vy0, 2).filter((q) => q.m !== 'low' && q.m !== 'foliage' && q.id !== 'tree'), [], vx0, vy0, this.facing, 0.62, 0); this.blocked = bt.events.length > 0; }
    if (this.meleeT >= 0) { this.meleeT += dt; if (!this.meleeHit && this.meleeT > this.meleeDef.time * 0.35) { this.meleeHit = true; this.meleeStrike(); } if (this.meleeT > this.meleeDef.time) this.meleeT = -1; }
    const bob = this.clamb ? -Math.sin(Math.min(1, this.clamb.t) * Math.PI) * 14 : speed > 0.2 && this.stance !== 'prone' ? Math.sin(this.elapsed * (running ? 11 : 7)) * (running ? 2 : 0.8) : 0;
    this.roll *= Math.max(0, 1 - dt * 9); this.flinchT -= dt; this.throwAnim += dt; this.doorT -= dt;
    // night vision flipped (key or menu): swap the goggles layer and play the flip
    if (this.nv !== this.prevNv) { this.playAct(this.nv === 'off' ? ['nv4', 'nv3', 'nv2', 'nv1'] : ['nv1', 'nv2', 'nv3', 'nv4'], 0.45); this.prevNv = this.nv; this.updateSprite(); }
    // a pump or bolt gun works its action after each shot
    if (this.lastShot !== this.shotSeen) { this.shotSeen = this.lastShot; const m = this.gun.def.modes[0]; if (m === 'PUMP' || m === 'BOLT') this.playAct(m === 'PUMP' ? ['pump1', 'pump2', 'pump3'] : ['bolt1', 'bolt2', 'bolt3'], Math.min(0.6, 48 / this.gun.def.rpm)); }
    const fr = this.pickFrame(dt, menu), up = fr.up, gr = this.gun;
    this.rig.update({ x: fr.full ? this.x : vx0, y: fr.full ? this.y : vy0, facing: this.facing, vx: this.vx, vy: this.vy, stance: this.stance, running, upper: up, kick: this.kick,
      roll: this.lean * 0.12 + this.roll, bob, full: fr.full, fullAng: fr.fullAng, legFrame: fr.legFrame }, dt);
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
    this.stepRounds(dt);
    if (this.pick) {
      const pk = this.pick; pk.t += dt; this.hudDirty = true;
      if (Math.hypot(this.vx, this.vy) > 0.5 || !pk.d.locked) { this.pick = null; if (pk.d.locked) this.say('Stopped picking'); }
      else {
        if (Math.floor(pk.t / 1.6) !== Math.floor((pk.t - dt) / 1.6)) { sfxClick(); this.enemiesHear(this.x, this.y, 3, 'step'); }
        if (this.noteT <= 0.2) this.say(`Picking the lock · ${Math.max(0, Math.ceil(8 - pk.t))} s`);
        if (pk.t >= 8) { pk.d.locked = false; this.pick = null; sfxDoor(true); pk.d.target = pk.d.open; this.say('Unlocked'); if (this.rand() < 0.25) kitTake(this.kit, 'lockpick', 1); }
      }
    }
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
      if (d.lv !== this.lv) continue;
      const [mx, my] = this.doorMid(d), dd = Math.hypot(this.x - mx, this.y - my);
      if (dd < 0.9 && !d.locked && Math.abs(wrapAngle(d.target - d.closed)) < 0.1 && Math.abs(wrapAngle(Math.atan2(my - this.y, mx - this.x) - Math.atan2(this.vy, this.vx))) < 0.9) {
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

    // --- location callouts (the most specific place you're in)
    if (this.stream.frame % 15 === 0) { const zone = this.zoneAt(this.x, this.y); if (zone) this.hud.location(zone.name, zone.area); }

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
    this.blind = Math.max(0, this.blind - dt); this.flashed.style.opacity = String(Math.min(settings.reduceFlash ? 0.55 : 1, this.blind / 2.5));

    // --- extraction: each exit has its own rule (on foot, helicopter holdout, fuel, toll, closed)
    if (this.heliT > 0) { this.heliT -= dt; if (this.heliT <= 0) { this.heliT = 0; this.say('Helicopter is down at the FOB pad'); } }
    const ex = L.extracts.map((e) => ({ e, d: Math.hypot(Math.max(e.r[0] - this.x, 0, this.x - e.r[2]), Math.max(e.r[1] - this.y, 0, this.y - e.r[3])) })).sort((a, c) => a.d - c.d)[0];
    const why = this.extractBlocked(ex.e);
    if (ex.d > 0 || why) this.extracting = false;                                        // stepping out cancels
    if (ex.d === 0 && !why && !this.extracting) this.hud.objective(true, ex.e.name, 'F · Extract', 0);
    else if (ex.d === 0 && !why) {
      this.extractT += dt; this.hud.objective(true, ex.e.name, (8 - this.extractT).toFixed(1), this.extractT / 8);
      if (this.extractT >= 8) { this.payExtract(ex.e); this.lastExtract = ex.e.name; return this.end('extracted'); }
    } else {
      this.extractT = 0;
      const label = ex.e.rule === 'holdout' && this.heliT > 0 ? `Helicopter in ${Math.ceil(this.heliT)} s` : why && ex.d < 12 ? why : `${Math.round(ex.d)} m`;
      this.hud.objective(ex.d < 30 || this.heliT > 0, ex.e.name, label, 0);
    }

    // --- animals: they scatter from people and gunfire; birds and dogs give everyone away
    if (this.wild) {
      const threats: [number, number, number][] = [[this.x, this.y, Math.hypot(this.vx, this.vy)]];
      for (const f of this.foes) if (f.a.alive) threats.push([f.a.x, f.a.y, Math.hypot(f.vx, f.vy)]);
      if (this.elapsed - this.lastShot < 0.2) threats.push([this.x, this.y, Infinity]);
      for (const c of this.cuesL) if (c.kind === 'shots' && this.elapsed - c.t < 0.2) threats.push([c.x, c.y, Infinity]);
      for (const e of this.wild.update(dt, threats, this.x, this.y, this.stance !== 'stand' || Math.hypot(this.vx, this.vy) < 0.3)) {
        const d = Math.hypot(e.x - this.x, e.y - this.y), pan = Phaser.Math.Clamp((e.x - this.x) / 20, -1, 1);
        if (e.kind === 'flush') { if (e.sp === 'goose') sfxHonk(d, pan); else sfxFlush(d, pan); this.cue(e.x, e.y, 'birds'); this.enemiesHear(e.x, e.y, 60, 'animal'); }
        if (e.kind === 'bark') { sfxBark(d, pan); this.cue(e.x, e.y, 'dog'); this.enemiesHear(e.x, e.y, 35, 'animal'); }
        if (e.kind === 'bolt') this.cue(e.x, e.y, 'deer');
      }
      this.wild.draw((x, y) => this.canSeePt(x, y), this.elapsed, this.x, this.y, dt);
    }
    this.drawCues();
    if (Math.floor(this.elapsed * 2) !== Math.floor((this.elapsed - dt) * 2)) this.map.reveal(this.x, this.y, Math.max(25, Math.min(60, this.cond.range * 1.4)));
    this.map.draw(this.x, this.y, this.facing, this.elapsed); this.map.tick(dt);
    if (this.stream.frame % 6 === 0) this.qolHud(speed, running);
    this.heatT += dt; if (this.heatT > 8 * 60) { this.heatT = 0; this.raiseHeat(1); }

    // --- effects + crosshair (the ADS lines close in as you steady)
    this.drawEffects(dt, vx0, vy0);
    this.drawTop(vx0, vy0);
    { const g = this.shadeG; g.clear(); const [sx, sy, sa] = this.sun;
      if (sa > 0) {
        const one = (x: number, y: number, prone: boolean) => { g.fillStyle(0x000000, sa * 0.9).fillEllipse((x + sx * 1.2) * PPM, (y + sy * 1.2) * PPM, (prone ? 1.5 : 0.62) * PPM, (prone ? 0.5 : 0.42) * PPM); };
        if (this.lv === 0) one(vx0, vy0, this.stance === 'prone');
        for (const f of this.foes) if (f.a.alive && !f.gone && f.a.lv === 0 && this.lv === 0 && Math.abs(f.a.x - vx0) < 40 && Math.abs(f.a.y - vy0) < 30 && this.canSeePt(f.a.x, f.a.y)) one(f.a.x, f.a.y, false);
      } }
    this.post.feel(this.ads, this.hurtLevel());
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

  private collide(nx: number, ny: number, r: number, ox?: number, oy?: number, lv = this.lv): [number, number] {
    if (ox !== undefined && oy !== undefined && lv === 0 && this.ground.blocked(nx, ny)) {             // deep water: slide along the bank
      if (!this.ground.blocked(nx, oy)) ny = oy; else if (!this.ground.blocked(ox, ny)) nx = ox; else { nx = ox; ny = oy; }
    }
    for (const s of this.nearLv(nx, ny, r + 0.6, lv)) {
      if (s.m === 'foliage') continue;
      const [x0, y0, x1, y1] = s.r;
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
    const moving = Math.hypot(this.vx, this.vy) > 0.3;
    const ip = this.lv === 0 ? this.stream.plantAt(this.x, this.y) : null, stK = this.stance === 'prone' ? 1 : this.stance === 'crouch' ? 0.75 : 0.25;
    const groundHide = this.stance === 'stand' ? 0 : (COVER[this.ground.mat(this.x, this.y)] ?? 0) * (this.stance === 'prone' ? 1 : 0.5);
    const hidden = this.lv !== 0 ? 0 : Math.max(groundHide, ip ? PLANT[ip.k].hide * stK : 0) * (moving ? 0.45 : 1);
    for (const sq of this.squads) {
      const mates = this.foes.filter((f) => f.a.squad === sq.id && !f.gone).map((f) => f.a);
      const crew = this.foes.filter((q) => q.a.squad === sq.id && !q.gone);
      // drifters at their exit just leave the map (they made it out)
      if (sq.oneWay && !sq.alert) {
        const lead = crew.find((q) => q.a.alive), last = sq.patrol[sq.patrol.length - 1];
        if (lead && sq.patrolIdx >= sq.patrol.length - 1 && Math.hypot(lead.a.x - last[0], lead.a.y - last[1]) < 2.5) { for (const q of crew) if (q.a.alive) { q.gone = true; q.a.alive = false; q.s.setAlpha(0); } continue; }
        // and they take what they want from each container they stop at
        if (lead && sq.waitUntil && this.elapsed < sq.waitUntil) for (const l of this.loots) if (l.kind === 'container' && !l.opened && Math.hypot(l.x - lead.a.x, l.y - lead.a.y) < 3) {
          l.items = rollLoot(l.kind2!, l.seed!).filter(() => this.rand() < 0.35); while (l.items.length < 10) l.items.push(null); l.opened = true;
        }
      }
      for (const f of crew) {
        const a = f.a;
        const farAway = Math.abs(a.x - this.x) > 170 || Math.abs(a.y - this.y) > 170;
        if (farAway && !(sq.oneWay || sq.busy === 'supply' || sq.busy === 'stroll')) { f.s.setAlpha(0); continue; }   // far away: asleep until you get closer (travellers keep travelling)
        if (farAway) f.s.setAlpha(0);
        const w = this.aiWorld(a.x, a.y, a.lv), same = a.lv === this.lv;
        // you can see them if they're in your view (drawn above roofs if they're inside a building you're looking into)
        const visible = same && this.canSeePt(a.x, a.y);
        f.vis += ((visible ? 1 : 0) - f.vis) * Math.min(1, dt * 10);
        const inB = this.roofs.findIndex((r) => inRect(a.x, a.y, r.inside));
        f.s.setAlpha(f.vis).setDepth(this.lv !== 0 ? 25.5 : inB >= 0 && visible && !inRect(this.x, this.y, this.roofs[inB].inside) ? 21 : 10);
        if (!a.alive) continue;
        f.blind = Math.max(0, f.blind - dt); f.supp -= dt;
        // ---- what they sense of you
        const dx = vx0 - a.x, dy = vy0 - a.y, dist = Math.hypot(dx, dy), ang = Math.atan2(dy, dx);
        let sees = false, gain = 0;
        // fairness (0.6.5 playtest): nobody can spot or shoot you from off your screen. They have to step into view first
        // (1 m in from the edge), so you always have a chance to see who's shooting. Hearing still brings them to you.
        const wv = this.cameras.main.worldView, M = PPM * 1.0;
        const onScreen = a.x * PPM > wv.x + M && a.x * PPM < wv.right - M && a.y * PPM > wv.y + M && a.y * PPM < wv.bottom - M;
        if (same && dist < 70 && f.blind <= 0 && onScreen) {
          const inView = Math.abs(wrapAngle(ang - a.facing)) < (a.state === 'combat' ? 1.6 : 1.15) || dist < 2.5;
          if (inView && clearSight(this.nearSight((a.x + vx0) / 2, (a.y + vy0) / 2, dist / 2 + 1), a.x, a.y, vx0, vy0) && !smokeBlocks(this.smokes, [a.x, a.y], [vx0, vy0])) {
            const lit = this.torch && this.cond.torch > 0, inBeam = lit && Math.abs(wrapAngle(Math.atan2(a.y - this.y, a.x - this.x) - this.facing)) < 20 * D2R && dist < 30;
            const seesLight = lit && Math.abs(wrapAngle(ang - a.facing)) < 1.0;
            const theirBeam = f.torch && Math.abs(wrapAngle(ang - a.facing)) < 18 * D2R && dist < 20;       // you're in their flashlight
            const spot = inBeam || theirBeam ? 1.6 : seesLight ? Math.max(this.cond.enemySpot, 0.9) : this.cond.enemySpot;
            const stanceK = (this.stance === 'prone' ? 0.35 : this.stance === 'crouch' ? 0.65 : 1) * (1 - hidden * (dist < 6 ? 0.4 : 0.9));
            // Roughly what you could see on your own screen; past ~25 m they need a reason (you firing, sprinting or using a light)
            const loud = this.elapsed - this.lastShot < 1.5 || this.elapsed - this.lastRun < 0.3 || inBeam || seesLight;
            const distK = dist < 6 ? 2.6 : dist < 14 ? 1.5 : dist < 22 ? 0.75 : dist < 32 ? (loud ? 0.45 : 0.12) : loud ? 0.25 : 0;
            const range = Math.max(this.cond.range, inBeam || seesLight ? 40 : 0, theirBeam ? 20 : 0, this.light === 'night' ? (f.nv ? 26 : 10) : 0);
            const screened = this.stance !== 'stand' && this.lv === 0 && dist > 4 && this.stream.plantsOnLine(a.x, a.y, vx0, vy0, 10).length > 0;
            if (dist < range * 1.1 && distK > 0 && !(screened && !loud && this.stance === 'prone')) { sees = true; gain = DIFF[settings.difficulty].spot * 0.75 * stanceK * (screened ? 0.2 : 1) * (moving ? 1.3 : 0.75) * spot * distK * (this.elapsed - this.lastShot < 0.5 ? 1.8 : 1); }
          }
        }
        // ---- the Militia are wary, not hostile: they watch you, warn you off, and only fire if you push it
        const hateYou = hostile(f.fac, 'player', this.provoked);
        if (f.fac === 'militia' && !hateYou) {
          f.watch = sees ? Math.min(2, f.watch + gain * dt) : Math.max(0, f.watch - dt * (f.watching ? 0.08 : 0.2));
          if (f.watch >= 1) f.watching = true; else if (f.watch < 0.2 || dist > 45) f.watching = false;
          const aimed = this.ads > 0.5 && dist < 45 && Math.abs(wrapAngle(Math.atan2(a.y - this.y, a.x - this.x) - this.facing)) < 4 * D2R && visible;
          f.aimT = aimed ? f.aimT + dt : Math.max(0, f.aimT - dt * 0.5);
          f.closeT = f.watching && dist < 9 ? f.closeT + dt : Math.max(0, f.closeT - dt * 0.5);
          if (f.watching && sees && this.elapsed - this.warnT > 6 && dist < 40) { this.warnT = this.elapsed; this.say(`Militia: ${(f.aimT > 0.4 || f.closeT > 1.5 ? MILITIA_LAST : MILITIA_WARN)[Math.floor(this.rand() * 2)]}`); this.cue(a.x, a.y, 'voice'); }
          if (f.aimT > 1.6 || f.closeT > 4) { this.provoked = true; this.say('The Militia are shooting at you'); }
        }
        // ---- pick a target: you (if they're hostile to you) or someone from another faction they can see
        f.scanT -= dt;
        if (f.tgt && (!f.tgt.a.alive || f.tgt.a.lv !== a.lv || Math.hypot(f.tgt.a.x - a.x, f.tgt.a.y - a.y) > 60)) f.tgt = null;
        if (f.scanT <= 0) {
          f.scanT = 0.35 + this.rand() * 0.2;
          let best: Foe | null = null, bd = 45;
          for (const o of this.foes) {
            if (!o.a.alive || o.gone || o.a.lv !== a.lv || !hostile(f.fac, o.fac)) continue;
            const d = Math.hypot(o.a.x - a.x, o.a.y - a.y); if (d > bd) continue;
            const oa = Math.atan2(o.a.y - a.y, o.a.x - a.x);
            if (Math.abs(wrapAngle(oa - a.facing)) > 1.3 && d > 4 && f.tgt !== o) continue;
            if (!clearSight(this.nearLv((a.x + o.a.x) / 2, (a.y + o.a.y) / 2, d / 2 + 1, a.lv).filter((q) => q.id !== 'tree'), a.x, a.y, o.a.x, o.a.y)) continue;
            best = o; bd = d;
          }
          if (best) f.tgt = best;
        }
        const youFirst = hateYou && sees && (!f.tgt || dist < Math.hypot(f.tgt.a.x - a.x, f.tgt.a.y - a.y) + 5);
        const tg = youFirst || !f.tgt ? null : f.tgt;
        const sense = tg ? { sees: true, px: tg.a.x, py: tg.a.y, gain: 1.4 } : { sees: hateYou && sees, px: vx0, py: vy0, gain };
        const wasSeeing = a.aware >= 1 && this.elapsed - a.lastSeen < 2;
        const it = think(a, sq, mates, sense, w, dt);
        if (!tg && !wasSeeing && a.aware >= 1 && sees) f.contact = this.elapsed;
        if (f.fac === 'militia' && !hateYou && !tg && f.watching && a.state !== 'combat') { it.face = ang; it.move = dist < 25 ? null : it.move; it.stance = 'stand'; }   // eyes on you
        if (f.blind > 0) { it.fire = false; it.move = null; }
        // ---- searching a building: clear its rooms; follow you up or down the stairs
        if (a.state === 'search' && f.prev !== 'search') {
          const k = a.lastKnown; if (k && this.roofs.some((rf) => inRect(k.x, k.y, rf.inside))) a.rooms = this.roomsOf(k.x, k.y, a.lv);
          if (this.lv !== a.lv && k) f.stairTo = this.L.stairs.find((st) => st.lv === a.lv && st.to === this.lv && Math.hypot((st.r[0] + st.r[2]) / 2 - k.x, (st.r[1] + st.r[3]) / 2 - k.y) < 12) ?? null;
        }
        if (a.state === 'patrol' && a.lv !== 0 && !f.stairTo) f.stairTo = this.L.stairs.find((st) => st.lv === a.lv && st.to === 0 && Math.hypot((st.r[0] + st.r[2]) / 2 - a.x, (st.r[1] + st.r[3]) / 2 - a.y) < 30) ?? null;
        if (f.stairTo && a.state !== 'combat') {
          const st = f.stairTo, c: Pt = [(st.r[0] + st.r[2]) / 2, (st.r[1] + st.r[3]) / 2];
          if (inRect(a.x, a.y, [st.r[0] - 0.3, st.r[1] - 0.3, st.r[2] + 0.3, st.r[3] + 0.3])) {
            a.lv = st.to; f.stairTo = null; f.spath = undefined; f.sgoal = null; a.path = []; a.goal = null; sfxDoor(false);
            if (st.to !== 0) { a.state = 'search'; a.searchUntil = this.elapsed + 35; a.rooms = this.roomsOf(a.x, a.y, a.lv); if (a.lv === this.lv) a.lastKnown = { x: this.x, y: this.y, t: this.elapsed }; }
          } else {
            // walk a real route to the stairs (through the door, not into the wall)
            if (f.sgoal !== st || !f.spath) { f.sgoal = st; f.spath = w.nav.path(a.x, a.y, c[0], c[1]) ?? [c]; }
            while (f.spath.length > 1 && Math.hypot(f.spath[0][0] - a.x, f.spath[0][1] - a.y) < 0.35) f.spath.shift();
            it.move = f.spath[0] ?? c; it.speed = AI.alertWalk; it.face = null; it.fire = false;
          }
        }
        f.prev = a.state;
        // flee a live frag nearby
        // they only react once it's landed nearby and they've noticed it (not everyone does in time)
        const frag = this.nades.find((n) => n.kind === 'frag' && n.by !== a.id && n.z < 0.3 && n.bounced > 0 && Math.hypot(n.x - a.x, n.y - a.y) < 6
          && n.fuse < NADE.frag.fuse - 1.2 && ((n.id * 7 + a.id.charCodeAt(1)) % 10) < 6);
        if (frag && a.lv === 0) { const fa = Math.atan2(a.y - frag.y, a.x - frag.x); const g = this.nav.nearest(a.x + Math.cos(fa) * 7, a.y + Math.sin(fa) * 7, 4); if (g) { it.move = g; it.speed = 4; it.fire = false; } }
        // turn and move
        if (it.face !== null) { const df = wrapAngle(it.face - a.facing); if (Math.abs(df) > 0.03) a.facing += Phaser.Math.Clamp(df * 3.2 * dt, -dt * 2.8, dt * 2.8) + Math.sign(df) * Math.min(Math.abs(df), dt * 0.4); }   // eased, deliberate turns
        a.stance = it.stance;
        if (f.clamb) {   // 0.6.8: climbing over a low wall (1 s, same frames as yours)
          const c = f.clamb; c.t = Math.min(1, c.t + dt); const k = c.t * c.t * (3 - 2 * c.t);
          a.x = c.x0 + (c.x1 - c.x0) * k; a.y = c.y0 + (c.y1 - c.y0) * k; it.fire = false; it.move = null;
          if (c.t >= 1) { f.clamb = undefined; f.stuckT = 0; }
        }
        if (it.move && !f.clamb && a.lv === 0) {
          const mdx = it.move[0] - a.x, mdy = it.move[1] - a.y, md = Math.hypot(mdx, mdy);
          if (md > 0.05) { const c = this.foeClamber(a.x, a.y, Math.atan2(mdy, mdx)); if (c) { f.clamb = { ...c, t: 0 }; it.move = null; it.fire = false; const dP = Math.hypot(a.x - this.x, a.y - this.y); if (dP < 18) sfxRustle(true); } }
        }
        if (it.move) {
          const mdx = it.move[0] - a.x, mdy = it.move[1] - a.y, md = Math.hypot(mdx, mdy);
          if (md > 0.05) {
            const sp = it.speed * (a.stance === 'crouch' ? 0.6 : 1), step = Math.min(md, sp * dt);
            if (it.face === null) a.facing += Phaser.Math.Clamp(wrapAngle(Math.atan2(mdy, mdx) - a.facing), -dt * 3.2, dt * 3.2);
            const px = a.x, py = a.y;
            [a.x, a.y] = this.collide(a.x + mdx / md * step, a.y + mdy / md * step, 0.24, a.x, a.y, a.lv);
            const mv = Math.hypot(a.x - px, a.y - py); f.stepAcc += mv;
            // snagged on a corner: after a while with no progress, plan again from here (no more sideways twitch)
            f.stuckT = mv < step * 0.25 ? (f.stuckT ?? 0) + dt : 0;
            if (f.stuckT > 1.4) {
              f.stuckT = 0; a.goal = null; a.path = [];
              if (f.spath && f.sgoal) { const c: Pt = [(f.sgoal.r[0] + f.sgoal.r[2]) / 2, (f.sgoal.r[1] + f.sgoal.r[3]) / 2]; f.spath = w.nav.path(a.x, a.y, c[0], c[1]) ?? [c]; }
              const g = w.nav.nearest(a.x, a.y, 1.5); if (g && Math.hypot(g[0] - a.x, g[1] - a.y) > 0.05) { a.goal = null; a.path = [g]; }   // step to the nearest open spot, once
            }
            if (f.stepAcc > (sp > 3 ? 1.35 : 0.8)) {
              f.stepAcc = 0; const dP = Math.hypot(a.x - this.x, a.y - this.y) * (same ? 1 : 1.6);
              if (dP < (sp > 3 ? 28 : 16) * (this.cond.rain ? 0.6 : 1) && sp > 3) this.cue(a.x, a.y, 'steps');
              if (dP < (sp > 3 ? 28 : 16) * (this.cond.rain ? 0.6 : 1)) sfxStep(a.lv === 0 ? SURFACE[this.ground.mat(a.x, a.y)] ?? 'grass' : 'wood', sp > 3, dP, Phaser.Math.Clamp((a.x - this.x) / 12, -1, 1));
            }
            // open doors in the way
            for (const d of this.doors) {
              if (d.lv !== a.lv) continue;
              const [mx, my] = this.doorMid(d);
              if (Math.hypot(a.x - mx, a.y - my) < 1.1 && Math.abs(wrapAngle(d.target - d.closed)) < 0.1) { d.locked = false; d.target = d.open; sfxDoor(true); this.cue(mx, my, 'door'); }
            }
          }
        }
        // animate: legs from how far they actually moved, upper body from what they're doing
        f.vx += ((a.x - f.px) / dt - f.vx) * Math.min(1, dt * 12); f.vy += ((a.y - f.py) / dt - f.vy) * Math.min(1, dt * 12); f.px = a.x; f.py = a.y;
        f.flinch -= dt; f.throwT += dt;
        const fup: UpperFrame = f.flinch > 0 ? 'flinch' : f.throwT < 0.15 ? 'th2' : f.throwT < 0.45 ? 'th3' : a.reloadT > 0 ? reloadFrame(1 - a.reloadT / AI.reload) : 'idle';
        const fc = f.clamb;
        f.s.update({ x: a.x, y: a.y, facing: a.facing, vx: f.vx, vy: f.vy, stance: a.stance, running: Math.hypot(f.vx, f.vy) > 2.6, upper: fup,
          kick: it.fire ? 3 : 0, roll: f.flinch > 0 ? -0.15 : 0, bob: 0,
          full: fc ? (['clamber1', 'clamber2', 'clamber3', 'clamber4'] as FullFrame[])[Math.min(3, Math.floor(fc.t * 4))] : null, fullAng: fc ? Math.atan2(fc.y1 - fc.y0, fc.x1 - fc.x0) : undefined }, dt);
        if (it.fire) {
          const def = WEAPONS[f.gun] ?? WEAPONS.sv47;
          if (def.modes[0] !== 'AUTO' && def.modes.length === 1) { a.burst = 1; a.cool = Math.max(a.cool, def.modes[0] === 'PUMP' || def.modes[0] === 'BOLT' ? 1.0 : 0.55); }
          if (tg) this.foeFireAt(f, tg); else if (hateYou) this.foeFire(f, vx0, vy0, dist);
        }
        if (it.throwAt && !tg) {
          const n = throwNade('frag', a.x, a.y, it.throwAt[0] + (this.rand() - 0.5) * 3, it.throwAt[1] + (this.rand() - 0.5) * 3, a.id);
          this.nades.push(n); f.throwT = 0; sfxToss(dist, Phaser.Math.Clamp((a.x - this.x) / 12, -1, 1));
        }
        if (a.state === 'combat' && !tg && hateYou) this.startCombat();
      }
    }
  }
  private warnT = -99; private provoked = false;
  /** One faction shooting at another (you hear it; you might get caught in it). */
  private foeFireAt(f: Foe, o: Foe) {
    const a = f.a, def = WEAPONS[f.gun] ?? WEAPONS.sv47, dP = Math.hypot(a.x - this.x, a.y - this.y);
    sfxGun({ power: def.loud / 140, suppressed: def.suppressed, distance: dP * (a.lv === this.lv ? 1 : 1.5), pan: Phaser.Math.Clamp((a.x - this.x) / 12, -1, 1) }); this.cue(a.x, a.y, 'shots');
    const d = Math.hypot(o.a.x - a.x, o.a.y - a.y), err = (this.rand() - 0.5) * 2 * (0.035 + d * 0.004 + (a.path.length ? 0.05 : 0) + (f.supp > 0 ? 0.06 : 0));
    const ang = Math.atan2(o.a.y - a.y, o.a.x - a.x) + err, mx = a.x + Math.cos(ang) * 0.7, my = a.y + Math.sin(ang) * 0.7;
    const tr = traceShot(this.nearLv((mx + o.a.x) / 2, (my + o.a.y) / 2, d / 2 + 2, a.lv), [{ id: o.a.id, x: o.a.x, y: o.a.y, r: 0.28, lowCover: o.a.stance === 'crouch' }], mx, my, ang, 80, def.pen);
    if (a.lv === this.lv) {
      this.tracers.push({ x0: mx, y0: my, x1: mx + Math.cos(ang) * tr.end, y1: my + Math.sin(ang) * tr.end, t: 0.06, c: 0xffb070 });
      for (const ev of tr.events) this.impact(ev.x, ev.y, ev.m, ev.through, ang, ev.id);
    }
    // a stray round can still find you
    if (a.lv === this.lv && Math.abs(-(this.x - mx) * Math.sin(ang) + (this.y - my) * Math.cos(ang)) < 0.3 && (this.x - mx) * Math.cos(ang) + (this.y - my) * Math.sin(ang) > 0 && (this.x - mx) * Math.cos(ang) + (this.y - my) * Math.sin(ang) < tr.end && this.rand() < 0.5)
      this.takeHit(def.damage * def.pellets * 0.6, `Crossfire · ${f.role}`);
    if (tr.hit) this.hurtFoeBy(o, def.damage * def.pellets * this.falloff(def, d) * tr.hit.energy, f);
    else { o.supp = 1.5; if (o.a.state !== 'combat') hear(o.a, this.squadOf(o.a), a.x, a.y, 'shot', this.aiWorld(o.a.x, o.a.y, o.a.lv)); }
  }
  private falloff(def: (typeof WEAPONS)[string], d: number) { const [n, fr] = def.falloff; return d <= n ? 1 : d >= fr ? 0.35 : 1 - 0.65 * (d - n) / (fr - n); }
  private hurtFoeBy(o: Foe, dmg: number, by: Foe) {
    const r = this.rand(), zone = r < 0.07 ? 'head' : r < 0.5 ? 'thorax' : 'limb';
    let dealt = dmg * (zone === 'head' ? 3 : zone === 'limb' ? 0.65 : 1);
    const cls = o.kit.equip.armor ? item(o.kit.equip.armor.id).armor!.cls : 0; if (zone === 'thorax' && this.rand() < PLATE[cls]) dealt = 6;
    o.a.hp -= dealt; o.flinch = 0.22; o.a.cool = Math.max(o.a.cool, 0.3); o.tgt = by;
    if (o.a.state !== 'combat') hear(o.a, this.squadOf(o.a), by.a.x, by.a.y, 'shot', this.aiWorld(o.a.x, o.a.y, o.a.lv));
    if (o.a.lv === this.lv && Math.hypot(o.a.x - this.x, o.a.y - this.y) < 40) { sfxFlesh(); this.bleedFx(o.a.x, o.a.y, Math.atan2(o.a.y - by.a.y, o.a.x - by.a.x), dealt > 10 ? 8 : 3); }
    if (o.a.hp <= 0 && o.a.alive) {
      const a = Math.atan2(o.a.y - by.a.y, o.a.x - by.a.x);
      o.a.alive = false; o.a.state = 'dead'; o.dead = true; this.addBody(o);
      o.s.kill(`${o.key}_dead`, o.a.x + Math.cos(a) * 0.3, o.a.y + Math.sin(a) * 0.3, a + Math.PI);
    }
  }
  private canSeePt(x: number, y: number) { return pointInPoly(x, y, this.poly) || pointInPoly(x, y, this.circ) || pointInPoly(x, y, this.nearPoly); }
  private lastShot = -9;
  /** Why you can't leave by this exit right now (null = you can). */
  private extractBlocked(e: Extract): string | null {
    if (e.rule === 'closed') return 'Closed · needs militia reputation';
    if (e.rule === 'holdout') return this.heliT < 0 ? 'F · Call the helicopter (2:00 holdout)' : this.heliT > 0 ? `Hold on · ${Math.ceil(this.heliT)} s` : null;
    if (e.rule === 'fuel') return kitCount(this.kit, e.item ?? 't_fuel', ALL) > 0 ? null : 'Needs a fuel can';
    if (e.rule === 'toll') return kitCount(this.kit, 'cash', ALL) >= (e.cost ?? 500) ? null : `Toll · $${e.cost ?? 500} in cash`;
    return null;
  }
  private payExtract(e: Extract) {
    if (e.rule === 'fuel') kitTake(this.kit, e.item ?? 't_fuel', 1, ALL);
    if (e.rule === 'toll') kitTake(this.kit, 'cash', e.cost ?? 500, ALL);
  }
  private foeFire(f: Foe, vx0: number, vy0: number, dist: number) {
    const a = f.a, moving = Math.hypot(this.vx, this.vy) > 0.5, def = WEAPONS[f.gun] ?? WEAPONS.sv47;
    const pan = Phaser.Math.Clamp((a.x - this.x) / 12, -1, 1);
    sfxGun({ power: def.loud / 140, suppressed: def.suppressed, distance: dist, pan }); this.cue(a.x, a.y, 'shots');
    // accuracy: worse at range, against a moving target, in the dark, and while they're moving
    const dark = this.light === 'night' ? 0.03 : this.light === 'dusk' ? 0.012 : 0;
    const settling = Math.max(0, 1.5 - (this.elapsed - (f.contact ?? this.elapsed))) * 0.05;   // first shots after contact are wild
    const supp = f.supp > 0 ? 0.06 : 0;                                                            // your near misses throw them off
    const err = DIFF[settings.difficulty].aim * (this.rand() - 0.5) * 2 * (0.028 + dist * 0.0032 + (moving ? 0.06 : 0) + dark + (a.path.length ? 0.05 : 0) + settling + supp + (f.fac === 'coalition' ? 0 : 0.015));
    const ang = a.facing + err, mx = a.x + Math.cos(ang) * 0.7, my = a.y + Math.sin(ang) * 0.7;
    // 0.6.8: real rounds, with travel time and drop, like yours (pellets spread)
    const h0 = a.stance === 'crouch' ? 0.95 : 1.4;
    for (let k = 0; k < def.pellets; k++) {
      const pa = ang + (def.pellets > 1 ? (this.rand() - 0.5) * def.hip * D2R : 0);
      this.rounds.push({ x: mx, y: my, a: pa, v: def.vel ?? 800, dist: 0, e: 1, d: def, h0, bounced: 0, by: f });
    }
    this.lastHitFrom = [a.x, a.y, this.elapsed];
    void vx0; void vy0;
  }

  // ------------------------------------------------------------------ drawing
  private drawDoors() {
    const g = this.doorG; g.clear();
    for (const d of this.doors) {
      if (d.lv !== this.lv || Math.abs(d.hx - this.x) > 40 || Math.abs(d.hy - this.y) > 30) continue;
      const ex = d.hx + Math.cos(d.ang) * d.len, ey = d.hy + Math.sin(d.ang) * d.len;
      g.lineStyle(9, 0x241c16, 1).lineBetween(d.hx * PPM, d.hy * PPM, ex * PPM, ey * PPM);
      g.lineStyle(5, d.id.includes('front') ? 0x6a8a96 : 0x7a5a3c, 1).lineBetween(d.hx * PPM, d.hy * PPM, ex * PPM, ey * PPM);
      g.fillStyle(0x3a3a3a, 1).fillCircle(d.hx * PPM, d.hy * PPM, 5);
    }
  }
  private drawLight(vx0: number, vy0: number) {
    const dark = this.light === 'night' || this.lv < 0, c = this.cond, half = (this.ads > 0.5 ? 38 : 55) * D2R, soft = 14 * D2R, torch = this.torch && c.torch > 0;
    const nv = this.nv !== 'off' || this.thermal, nvR = this.nv === 'white' ? 44 : 36, cr = nv ? Math.max(c.range, nvR) : c.range;
    const beamRange = dark ? 24 : 16, beamHalf = 20 * D2R, reach = Math.max(cr, beamRange) + 2;
    const sol = this.nearView(vx0, vy0, reach), sm = this.smokes.length > 0;
    const smoke = (a: number, r: number) => (sm ? Math.min(r, smokeRange(this.smokes, vx0, vy0, a)) : r);
    const range = (a: number) => smoke(a, torch && Math.abs(wrapAngle(a - this.facing)) < beamHalf ? Math.max(cr, beamRange) : cr);
    this.poly = visibility(sol, vx0, vy0, this.facing, half, range, 150);
    this.circ = circleVisibility(sol, vx0, vy0, 3, 48);                                   // always see ~3 m around you
    this.nearPoly = visibility(sol, vx0, vy0, this.facing, 100 * D2R, () => Math.min(c.range, 6.5), 90);   // peripheral vision close in
    const L = this.lit; L.begin();
    const wide = visibility(sol, vx0, vy0, this.facing, half + soft, (a) => smoke(a, cr), 170).slice(1);
    L.cone(vx0, vy0, wide, Math.round(170 * soft / (2 * (half + soft))) + 2, cr, nv && dark ? 3.2 : 1);
    L.cone(vx0, vy0, this.nearPoly.slice(1), 14, 6.5, 0.85);
    L.ring(vx0, vy0, this.circ, dark ? 0.6 : 0.85);
    if (torch) L.beam(vx0, vy0, visibility(sol, vx0, vy0, this.facing, beamHalf, (a) => smoke(a, beamRange), 60).slice(1), beamRange, dark ? 1 : 0.6);
    for (const f of this.foes) if (f.torch && f.a.alive && !f.gone && f.a.lv === this.lv && Math.abs(f.a.x - vx0) < 45 && Math.abs(f.a.y - vy0) < 30) {
      const fs = this.nearView(f.a.x, f.a.y, 18);
      L.beam(f.a.x, f.a.y, visibility(fs, f.a.x, f.a.y, f.a.facing, 18 * D2R, () => 16, 22).slice(1), 16, 0.75);
    }
    if (this.flash > 0 && !settings.reduceFlash) L.pool(vx0 + Math.cos(this.facing) * 0.8, vy0 + Math.sin(this.facing) * 0.8, circleVisibility(sol, vx0 + Math.cos(this.facing) * 0.8, vy0 + Math.sin(this.facing) * 0.8, 4, 32), this.gun.def.suppressed ? 0x302a20 : 0x806a48);
    L.end();
  }
  /** Above the light map: the weapon laser and, through a thermal scope, the heat of living things. */
  private drawTop(vx0: number, vy0: number) {
    const g = this.topG; g.clear();
    const dark = this.light === 'night' || this.lv < 0, d = this.gun.def;
    // thermal: only while aiming through the scope; white-hot through grass, smoke and the dark, never through walls
    const th = !!d.thermal && this.ads > 0.6;
    if (th !== this.thermal) { this.thermal = th; this.post.setVision(th ? 'thermal' : this.nv); }
    if (th) {
      const sol = this.nearView(vx0, vy0, 90).filter((q) => q.m !== 'glass');
      const hot: [number, number, number][] = this.foes.filter((f) => f.a.alive && !f.gone && f.a.lv === this.lv).map((f) => [f.a.x, f.a.y, 0.34]);
      if (this.wild && this.lv === 0) for (const an of this.wild.animals) if (an.state !== 'gone') hot.push([an.x, an.y, an.state === 'dead' ? 0 : an.sp === 'deer' ? 0.5 : an.sp === 'dog' ? 0.3 : 0.14]);
      for (const [x, y, r] of hot) {
        if (r <= 0 || Math.hypot(x - vx0, y - vy0) > 90 || Math.abs(wrapAngle(Math.atan2(y - vy0, x - vx0) - this.facing)) > 0.75 || !clearSight(sol, vx0, vy0, x, y)) continue;
        g.fillStyle(0xffffff, 0.25).fillCircle(x * PPM, y * PPM, r * 1.7 * PPM); g.fillStyle(0xffffff, 0.9).fillCircle(x * PPM, y * PPM, r * PPM);
      }
    } else if (this.post.vision !== this.nv) this.post.setVision(this.nv);
    // optional warning: a red pulse on an enemy you can see who's about to fire at you
    if (settings.firePulse) for (const f of this.foes) {
      const a = f.a; if (!a.alive || a.lv !== this.lv || a.state !== 'combat' || a.aware < 1 || a.reloadT > 0 || a.mag <= 0 || a.cool > 0.35 || !this.canSeePt(a.x, a.y)) continue;
      const k = 0.5 + 0.5 * Math.sin(this.elapsed * 18); g.lineStyle(3, 0xe0483e, 0.5 + 0.4 * k).strokeCircle(a.x * PPM, a.y * PPM, (0.45 + 0.1 * k) * PPM);
    }
    // 0.6.8: Coalition night vision runs an IR illuminator. Invisible to the naked eye; through your own NV it's a pale beam
    if (this.nv !== 'off') for (const f of this.foes) {
      const a = f.a; if (!f.nv || !a.alive || f.gone || a.lv !== this.lv || Math.abs(a.x - vx0) > 40 || Math.abs(a.y - vy0) > 28) continue;
      const t = traceShot(this.nearView(a.x, a.y, 22).filter((q) => q.m !== 'glass' && q.m !== 'low' && q.m !== 'foliage'), [], a.x, a.y, a.facing, 22, 0).end;
      for (const [w, al] of [[0.28, 0.05], [0.14, 0.07]] as const) {
        const l = a.facing - w, r2 = a.facing + w;
        g.fillStyle(0xe8fff0, al).fillTriangle(a.x * PPM, a.y * PPM, (a.x + Math.cos(l) * t) * PPM, (a.y + Math.sin(l) * t) * PPM, (a.x + Math.cos(r2) * t) * PPM, (a.y + Math.sin(r2) * t) * PPM);
      }
      g.fillStyle(0xffffff, 0.9).fillCircle((a.x + Math.cos(a.facing) * 0.25) * PPM, (a.y + Math.sin(a.facing) * 0.25) * PPM, 3);
    }
    // laser: from the muzzle to the first thing it touches
    if (d.laser && this.laserOn && !this.clamb && this.gHeld < 0) {
      const mx = vx0 + Math.cos(this.facing) * 0.75, my = vy0 + Math.sin(this.facing) * 0.75;
      const t = traceShot(this.nearView(mx, my, 60).filter((q) => q.m !== 'glass' && q.m !== 'low'), [], mx, my, this.facing, 60, 0).end;
      const ex = mx + Math.cos(this.facing) * t, ey = my + Math.sin(this.facing) * t, k = dark || this.nv !== 'off' ? 1 : 0.45;
      g.lineStyle(2, 0xff3020, 0.35 * k).lineBetween(mx * PPM, my * PPM, ex * PPM, ey * PPM);
      g.fillStyle(0xff4030, 0.9 * k).fillCircle(ex * PPM, ey * PPM, 4); g.fillStyle(0xff4030, 0.25 * k).fillCircle(ex * PPM, ey * PPM, 10);
      // anyone the beam passes close to (or who looks down it) starts to notice
      for (const f of this.foes) if (f.a.alive && f.a.lv === this.lv && f.a.aware < 1) {
        const along = (f.a.x - mx) * Math.cos(this.facing) + (f.a.y - my) * Math.sin(this.facing), off = Math.abs(-(f.a.x - mx) * Math.sin(this.facing) + (f.a.y - my) * Math.cos(this.facing));
        if (along > 0 && along < t + 1 && off < 2.5) f.a.aware = Math.min(0.99, f.a.aware + this.game.loop.delta / 1000 * (dark ? 0.6 : 0.25));
      }
    }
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
    const nearDoor = this.doors.some((d) => { if (d.lv !== this.lv) return false; const [mx, my] = this.doorMid(d); return Math.hypot(this.x - mx, this.y - my) < 1.4; });
    const stair = this.stairHere();
    const lt = this.nearLoot();
    const lockedNear = nearDoor && this.doors.some((d) => { if (d.lv !== this.lv || !d.locked) return false; const [mx, my] = this.doorMid(d); return Math.hypot(this.x - mx, this.y - my) < 1.4; });
    if (settings.hints && (nearDoor || lt || stair) && !this.note && !this.hm.open) this.say(lt ? `F · ${lt.kind === 'body' ? 'Search' : 'Open'} ${lt.name.toLowerCase()}` : stair ? `F · ${stair.to > stair.lv ? 'Go up' : 'Go down'}` : lockedNear ? 'Locked · F pick · V kick' : 'F · Door');
  }
  private drawDebug() {
    const g = this.dbgG; g.clear(); if (!this.dbg.on) return;
    const col: Record<string, number> = { brick: 0xff5050, wood: 0xffb050, door: 0xffd050, glass: 0x50d0ff, car: 0xc050ff, low: 0x50ff80, foliage: 0x2a8a3a };
    for (const s of this.near(this.x, this.y, 25)) g.lineStyle(2, col[s.m] ?? 0xffffff, 0.9).strokeRect(s.r[0] * PPM, s.r[1] * PPM, (s.r[2] - s.r[0]) * PPM, (s.r[3] - s.r[1]) * PPM);
    for (const f of this.foes) {
      g.lineStyle(2, f.a.alive ? 0xff3030 : 0x666666, 0.8).strokeCircle(f.a.x * PPM, f.a.y * PPM, 0.28 * PPM);
      if (f.a.path.length) { g.lineStyle(2, 0xffd050, 0.6).beginPath(); g.moveTo(f.a.x * PPM, f.a.y * PPM); for (const q of f.a.path) g.lineTo(q[0] * PPM, q[1] * PPM); g.strokePath(); }
      if (f.a.cover) g.fillStyle(0x50ff80, 0.8).fillCircle(f.a.cover[0] * PPM, f.a.cover[1] * PPM, 8);
    }
  }
}
