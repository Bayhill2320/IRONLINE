// First playable slice: Marlow, Main Street around Ray's Diner, at true scale (96 px = 1 m).
import Phaser from 'phaser';
import { Hud, Zone, ZoneState } from '../ui/hud';
import { EXPLORE_TRACKS, playMusic, sfxClick, sfxReload, sfxShot, stopMusic } from '../audio';
import { settings } from '../settings';

const PPM = 96;
const SPRITE_FORWARD = Phaser.Math.DegToRad(40);   // the top-down art faces 40° clockwise from east
const RAID_SECONDS = 25 * 60;
const EXTRACT = { x0: 30.6, y0: 8.9, x1: 32, y1: 16, secs: 8, name: 'EXTRACT · EAST ROAD' };
type Rect = [number, number, number, number];
interface Level {
  w: number; h: number; colliders: Rect[]; zones: { name: string | null; area: string; rect: Rect }[];
  roof: { img: string; x: number; y: number; inside: Rect }; awning: { img: string; x: number; y: number; under: Rect };
  player: [number, number]; enemies: { x: number; y: number; facing: number }[];
}
export interface RaidResult { outcome: 'extracted' | 'kia' | 'mia' | 'quit'; place: string; time: number; shots: number; hits: number; kills: number; killedBy?: string; }
interface Enemy { s: Phaser.GameObjects.Image; alive: boolean; hp: number; seen: number; cool: number; facing: number; }

const inRect = (x: number, y: number, r: Rect) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3];

export class RaidScene extends Phaser.Scene {
  private lvl!: Level; private hud!: Hud; private onEnd!: (r: RaidResult) => void;
  private player!: Phaser.GameObjects.Image; private roof!: Phaser.GameObjects.Image; private awning!: Phaser.GameObjects.Image;
  private fxg!: Phaser.GameObjects.Graphics; private casings!: Phaser.GameObjects.Graphics;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private enemies: Enemy[] = []; private tall: Rect[] = [];
  private px = 0; private py = 0; private aim = 0; private crouch = false; private stam = 1;
  private mags = [{ r: 30, est: false }, { r: 30, est: true }, { r: 30, est: true }, { r: 18, est: true }];
  private cur = 0; private mode: 'SEMI' | 'AUTO' = 'SEMI'; private fireCd = 0; private reloading = 0;
  private wounds: Partial<Record<Zone, ZoneState>> = {}; private hitsTaken = 0; private bleed = 0;
  private left = RAID_SECONDS; private heat = 1; private shots = 0; private hitsDone = 0; private kills = 0;
  private extractT = 0; private over = false; private combat = false; private paused = false;
  private tracers: { x0: number; y0: number; x1: number; y1: number; t: number; c: number }[] = [];

  constructor() { super('raid'); }
  init(data: { hudParent: HTMLElement; onEnd: (r: RaidResult) => void }) {
    this.onEnd = data.onEnd; this.hud = new Hud(data.hudParent);
    Object.assign(this, { enemies: [], wounds: {}, hitsTaken: 0, bleed: 0, left: RAID_SECONDS, heat: 1, shots: 0, hitsDone: 0, kills: 0,
      extractT: 0, over: false, combat: false, paused: false, tracers: [], cur: 0, mode: 'SEMI', crouch: false, stam: 1,
      mags: [{ r: 30, est: false }, { r: 30, est: true }, { r: 30, est: true }, { r: 18, est: true }] });
  }
  preload() {
    const B = import.meta.env.BASE_URL + 'assets/';
    this.load.json('marlow', B + 'marlow.json');
    ['marlow_ground', 'diner_roof', 'diner_awning', 'operator', 'coalition'].forEach((k) => this.load.image(k, `${B}img/${k}.png`));
  }
  create() {
    this.lvl = this.cache.json.get('marlow');
    const L = this.lvl;
    this.tall = L.colliders.filter((c) => !(c[1] >= 4.4 && c[3] <= 5.95) && !(c[1] >= 1.9 && c[3] <= 2.8) && !(c[0] === 5.6));   // booths/counter/table are low cover
    this.add.image(0, 0, 'marlow_ground').setOrigin(0);
    this.casings = this.add.graphics().setDepth(5);
    L.enemies.forEach((e) => {
      const s = this.add.image(e.x * PPM, e.y * PPM, 'coalition').setDepth(10).setRotation(Phaser.Math.DegToRad(e.facing) - SPRITE_FORWARD);
      this.enemies.push({ s, alive: true, hp: 2, seen: 0, cool: 1.5, facing: Phaser.Math.DegToRad(e.facing) });
    });
    [this.px, this.py] = [L.player[0] * PPM, L.player[1] * PPM];
    this.player = this.add.image(this.px, this.py, 'operator').setDepth(11);
    this.fxg = this.add.graphics().setDepth(12);
    this.roof = this.add.image(L.roof.x * PPM, L.roof.y * PPM, 'diner_roof').setOrigin(0).setDepth(20).setAlpha(0);
    this.awning = this.add.image(L.awning.x * PPM, L.awning.y * PPM, 'diner_awning').setOrigin(0).setDepth(20);
    const cam = this.cameras.main; cam.setBounds(0, 0, L.w * PPM, L.h * PPM); cam.setBackgroundColor('#000');
    this.fit(); this.scale.on('resize', this.fit, this);
    cam.centerOn(this.px, this.py);
    const kb = this.input.keyboard!;
    this.keys = kb.addKeys('W,A,S,D,SHIFT,C,R,H,B,T,ESC') as Record<string, Phaser.Input.Keyboard.Key>;
    this.keys.H.on('down', () => this.hud.toggle());
    this.keys.B.on('down', () => { this.mode = this.mode === 'SEMI' ? 'AUTO' : 'SEMI'; sfxClick(); this.refreshWeapon(); });
    this.keys.C.on('down', () => { this.crouch = !this.crouch; this.hud.stance(this.crouch ? 'CROUCH' : 'STAND'); });
    this.keys.R.on('down', () => this.reload());
    this.keys.T.on('down', () => { this.mags[this.cur].est = false; this.refreshWeapon('Checked: ' + this.describeMag(this.mags[this.cur].r)); });
    this.keys.ESC.on('down', () => this.togglePause());
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => { if (p.leftButtonDown() && !this.paused) this.fire(); });
    this.input.mouse?.disableContextMenu();
    this.hud.heat(this.heat); this.hud.stance('STAND'); this.refreshWeapon(); this.refreshBody();
    this.hud.location(null, 'MARLOW · MAIN STREET');
    if (settings.exploreMusic) playMusic(EXPLORE_TRACKS, { volume: 0.45, fade: 6000 }); else stopMusic(2000);
    (window as unknown as { __raid?: RaidScene }).__raid = this;   // handy for automated playtests
    this.events.once('shutdown', () => { this.hud.destroy(); this.scale.off('resize', this.fit, this); });
  }
  private fit() {
    // True scale: 11.25 m of world vertically on any screen (20 m wide at 16:9).
    this.cameras.main.setZoom(this.scale.height / 1080);
  }
  private describeMag(r: number) { return r >= 28 ? 'full' : r >= 20 ? 'about ¾' : r >= 12 ? 'about half' : r > 0 ? 'nearly empty' : 'empty'; }
  private refreshWeapon(note = '') {
    this.hud.weapon(this.mode, this.mags.map((m) => ({ f: m.r / 30, est: m.est })), this.cur, this.reloading > 0 ? 'Reloading…' : note);
  }
  private refreshBody() {
    const st: [string, string][] = [];
    if (this.bleed > 0) st.push([this.bleed > 1 ? 'Heavy bleed' : 'Light bleed', this.bleed > 1 ? '#E0483E' : '#E8772E']);
    this.hud.body(this.wounds, st);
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
  private reload() {
    if (this.reloading > 0 || this.mags.length < 2) return;
    this.reloading = 2.4; sfxReload(); this.refreshWeapon();
  }
  private fire() {
    if (this.over || this.reloading > 0 || this.fireCd > 0) return;
    const m = this.mags[this.cur];
    if (m.r <= 0) { sfxClick(); this.refreshWeapon('Empty · R to reload'); return; }
    m.r--; this.shots++; this.fireCd = this.mode === 'AUTO' ? 0.085 : 0.12;
    if (this.shots % 12 === 0) this.heat = Math.min(5, this.heat + 1), this.hud.heat(this.heat);
    sfxShot(0, true);
    const spread = (this.crouch ? 0.012 : 0.022) + (this.isMoving() ? 0.03 : 0);
    const a = this.aim + (Math.random() - 0.5) * spread * 2;
    const mx = this.px + Math.cos(this.aim) * 0.85 * PPM, my = this.py + Math.sin(this.aim) * 0.85 * PPM;
    const end = this.ray(mx, my, a, 60 * PPM);
    let hitE: Enemy | null = null, best = end.d;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = e.s.x - mx, dy = e.s.y - my, t = dx * Math.cos(a) + dy * Math.sin(a);
      if (t < 0 || t > best) continue;
      const off = Math.abs(-dx * Math.sin(a) + dy * Math.cos(a));
      if (off < 0.26 * PPM) { hitE = e; best = t; }
    }
    this.tracers.push({ x0: mx, y0: my, x1: mx + Math.cos(a) * best, y1: my + Math.sin(a) * best, t: 0.06, c: 0xffe28a });
    this.casings.fillStyle(0xc4a048, 1).fillRect(this.px + Math.cos(this.aim + 1.6) * 30 + (Math.random() - 0.5) * 30, this.py + Math.sin(this.aim + 1.6) * 30 + (Math.random() - 0.5) * 30, 5, 2);
    if (hitE) {
      this.hitsDone++; hitE.hp -= Math.random() < 0.3 ? 2 : 1; hitE.seen = Math.max(hitE.seen, 0.8);
      if (hitE.hp <= 0) {
        hitE.alive = false; this.kills++; this.heat = Math.min(5, this.heat + 1); this.hud.heat(this.heat);
        hitE.s.setTint(0x777777).setAlpha(0.85);
        this.casings.fillStyle(0x5a1410, 0.8).fillCircle(hitE.s.x + 10, hitE.s.y + 6, 26);
      }
    }
    this.startCombat();
    this.refreshWeapon();
  }
  private startCombat() { if (!this.combat) { this.combat = true; stopMusic(5000); } }
  private isMoving() { const k = this.keys; return k.W.isDown || k.A.isDown || k.S.isDown || k.D.isDown; }
  /** Distance along a ray until it hits a tall collider (walls, cars). */
  private ray(x: number, y: number, a: number, max: number) {
    const dx = Math.cos(a), dy = Math.sin(a); let best = max;
    for (const c of this.tall) {
      const [x0, y0, x1, y1] = c.map((v) => v * PPM);
      let tmin = 0, tmax = best;
      for (const [o, d, lo, hi] of [[x, dx, x0, x1], [y, dy, y0, y1]] as const) {
        if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { tmin = Infinity; break; } continue; }
        let t1 = (lo - o) / d, t2 = (hi - o) / d; if (t1 > t2) [t1, t2] = [t2, t1];
        tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); if (tmin > tmax) break;
      }
      if (tmin <= tmax && tmin < best && tmin > 0) best = tmin;
    }
    return { d: best };
  }
  private collide(nx: number, ny: number) {
    const r = 0.24 * PPM;
    for (const c of this.lvl.colliders) {
      const [x0, y0, x1, y1] = c.map((v) => v * PPM);
      const cx = Phaser.Math.Clamp(nx, x0, x1), cy = Phaser.Math.Clamp(ny, y0, y1);
      const dx = nx - cx, dy = ny - cy, d = Math.hypot(dx, dy);
      if (d < r) {
        if (d > 0.001) { nx = cx + (dx / d) * r; ny = cy + (dy / d) * r; }
        else { const pushes = [[x0 - r, ny], [x1 + r, ny], [nx, y0 - r], [nx, y1 + r]]; [nx, ny] = pushes.sort((p, q) => Math.hypot(p[0] - nx, p[1] - ny) - Math.hypot(q[0] - nx, q[1] - ny))[0]; }
      }
    }
    return [Phaser.Math.Clamp(nx, r, this.lvl.w * PPM - r), Phaser.Math.Clamp(ny, r, this.lvl.h * PPM - r)];
  }
  private takeHit(by: string) {
    const roll = Math.random(), zone: Zone = roll < 0.08 ? 'head' : roll < 0.38 ? 'thorax' : roll < 0.5 ? 'stomach' : roll < 0.62 ? 'larm' : roll < 0.74 ? 'rarm' : roll < 0.87 ? 'lleg' : 'rleg';
    const plated = zone === 'thorax' && Math.random() < 0.7;   // class 4 plate stops most thorax hits
    this.hud.hit(); this.cameras.main.shake(120, 0.004);
    if (plated) { this.wounds.thorax = this.wounds.thorax === 'hurt' ? 'crit' : 'hurt'; }
    else {
      this.hitsTaken++; this.bleed = Math.min(2, this.bleed + 1);
      this.wounds[zone] = this.wounds[zone] ? (zone === 'head' || zone === 'thorax' ? 'black' : 'crit') : zone === 'head' ? 'crit' : 'hurt';
    }
    this.refreshBody();
    const dead = this.wounds.head === 'black' || this.wounds.thorax === 'black' || (zone === 'head' && !plated && Math.random() < 0.6) || this.hitsTaken >= 4;
    if (dead) this.end('kia', by);
  }
  private end(outcome: RaidResult['outcome'], killedBy?: string) {
    if (this.over) return; this.over = true;
    stopMusic(1500);
    const zone = this.lvl.zones.find((z) => inRect(this.px / PPM, this.py / PPM, z.rect));
    const place = zone?.name || 'Main Street';
    this.onEnd({ outcome, place, time: RAID_SECONDS - Math.max(0, this.left), shots: this.shots, hits: this.hitsDone, kills: this.kills, killedBy });
  }
  update(_: number, deltaMs: number) {
    if (this.over || this.paused) return;
    const dt = Math.min(0.05, deltaMs / 1000), k = this.keys, L = this.lvl;
    // --- clock
    this.left -= dt; this.hud.clock(this.left); if (this.left <= 0) return this.end('mia');
    // --- movement (m/s): walk 1.5, crouch 0.8, run 4.2 while stamina lasts
    let mx = (k.D.isDown ? 1 : 0) - (k.A.isDown ? 1 : 0), my = (k.S.isDown ? 1 : 0) - (k.W.isDown ? 1 : 0);
    const len = Math.hypot(mx, my); if (len) { mx /= len; my /= len; }
    const legHurt = this.wounds.lleg || this.wounds.rleg;
    const running = k.SHIFT.isDown && len > 0 && !this.crouch && this.stam > 0.05 && !legHurt;
    const speed = (this.crouch ? 0.8 : running ? 4.2 : 1.5) * (legHurt ? 0.7 : 1);
    this.stam = Phaser.Math.Clamp(this.stam + (running ? -0.12 : 0.08) * dt, 0, 1); this.hud.stamina(this.stam);
    [this.px, this.py] = this.collide(this.px + mx * speed * PPM * dt, this.py + my * speed * PPM * dt);
    if (this.bleed > 0 && Math.random() < dt * 0.02 * this.bleed) this.casings.fillStyle(0x6a1812, 0.7).fillCircle(this.px + (Math.random() - 0.5) * 20, this.py + (Math.random() - 0.5) * 20, 3 + Math.random() * 4);
    // --- aim + facing
    const p = this.input.activePointer; p.updateWorldPoint(this.cameras.main);
    this.aim = Math.atan2(p.worldY - this.py, p.worldX - this.px);
    this.player.setPosition(this.px, this.py).setRotation(this.aim - SPRITE_FORWARD);
    this.hud.heading(Phaser.Math.RadToDeg(this.aim) + 90);
    // --- auto fire
    this.fireCd = Math.max(0, this.fireCd - dt);
    if (this.mode === 'AUTO' && p.leftButtonDown()) this.fire();
    if (this.reloading > 0) {
      this.reloading -= dt;
      if (this.reloading <= 0) {
        const old = this.mags.splice(this.cur, 1)[0]; const best = this.mags.reduce((b, m, i) => (m.r > this.mags[b].r ? i : b), 0);
        const next = this.mags.splice(best, 1)[0]; this.mags.unshift(next); if (old.r > 0) this.mags.push({ r: old.r, est: true });
        this.cur = 0; this.refreshWeapon();
      }
    }
    // --- camera: true scale, slides toward the aim (look-ahead)
    const cam = this.cameras.main, d = Math.min(Phaser.Math.Distance.Between(this.px, this.py, p.worldX, p.worldY), 6 * PPM);
    const tx = this.px + Math.cos(this.aim) * d * 0.4, ty = this.py + Math.sin(this.aim) * d * 0.4;
    cam.scrollX += (tx - cam.width / 2 - cam.scrollX) * Math.min(1, dt * 4);
    cam.scrollY += (ty - cam.height / 2 - cam.scrollY) * Math.min(1, dt * 4);
    // --- roof fade + awning fade + location
    const mpx = this.px / PPM, mpy = this.py / PPM;
    this.roof.setAlpha(Phaser.Math.Linear(this.roof.alpha, inRect(mpx, mpy, L.roof.inside) ? 0 : 1, Math.min(1, dt * 5)));
    this.awning.setAlpha(Phaser.Math.Linear(this.awning.alpha, inRect(mpx, mpy, L.awning.under) ? 0.25 : 1, Math.min(1, dt * 5)));
    const zone = L.zones.find((z) => inRect(mpx, mpy, z.rect)); if (zone) this.hud.location(zone.name, zone.area);
    // --- enemy: notices you with line of sight, turns, fires in bursts
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = this.px - e.s.x, dy = this.py - e.s.y, dist = Math.hypot(dx, dy) / PPM, ang = Math.atan2(dy, dx);
      const los = dist < 35 && this.ray(e.s.x, e.s.y, ang, dist * PPM).d >= dist * PPM - 2;
      const inView = Math.abs(Phaser.Math.Angle.Wrap(ang - e.facing)) < 1.3 || dist < 3;
      if (los && (inView || e.seen > 0)) e.seen = Math.min(2, e.seen + dt * (this.crouch ? 0.6 : 1.2) * (dist < 8 ? 2 : 1));
      else e.seen = Math.max(0, e.seen - dt * 0.4);
      if (e.seen > 0.3) e.facing = Phaser.Math.Angle.RotateTo(e.facing, ang, dt * 2.5);
      e.s.setRotation(e.facing - SPRITE_FORWARD);
      e.cool -= dt;
      if (e.seen >= 1 && los && e.cool <= 0) {
        e.cool = 1.1 + Math.random() * 0.9; this.startCombat(); sfxShot(dist, false);
        const pHit = Phaser.Math.Clamp(0.55 - dist / 70 - (this.isMoving() ? 0.15 : 0) - (this.crouch ? 0.1 : 0), 0.08, 0.6);
        const hit = Math.random() < pHit, miss = hit ? 0 : (Math.random() - 0.5) * 0.12;
        const end = hit ? dist * PPM : this.ray(e.s.x, e.s.y, ang + miss, 60 * PPM).d;
        this.tracers.push({ x0: e.s.x + Math.cos(ang) * 0.8 * PPM, y0: e.s.y + Math.sin(ang) * 0.8 * PPM, x1: e.s.x + Math.cos(ang + miss) * end, y1: e.s.y + Math.sin(ang + miss) * end, t: 0.07, c: 0xffb070 });
        if (hit) this.takeHit('Coalition rifleman · SV-47');
        if (this.over) return;
      }
    }
    // --- extraction: stand in the zone for 8 s
    if (inRect(mpx, mpy, [EXTRACT.x0, EXTRACT.y0, EXTRACT.x1, EXTRACT.y1])) {
      this.extractT += dt; this.hud.objective(true, EXTRACT.name, (EXTRACT.secs - this.extractT).toFixed(1), this.extractT / EXTRACT.secs);
      if (this.extractT >= EXTRACT.secs) return this.end('extracted');
    } else if (this.extractT > 0) { this.extractT = 0; this.hud.objective(false); }
    else this.hud.objective(mpx > 24, 'EXTRACT · EAST ROAD', `${Math.max(0, Math.round(EXTRACT.x0 - mpx))} m`, 0);
    // --- tracers + muzzle flash
    this.fxg.clear();
    this.tracers = this.tracers.filter((t) => (t.t -= dt) > 0);
    for (const t of this.tracers) { this.fxg.lineStyle(2, t.c, Math.min(1, t.t * 18)).lineBetween(t.x0, t.y0, t.x1, t.y1); }
  }
}
