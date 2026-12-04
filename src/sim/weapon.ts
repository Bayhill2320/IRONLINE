// A carried gun: its magazines, fire mode, bloom and reload state. Pure rules (no Phaser), unit-tested.
import { FireMode, WeaponDef } from '../data/weapons';

export interface Mag { rounds: number; est: boolean; }
export type Stance = 'stand' | 'crouch' | 'prone';
export interface SpreadCtx { ads: number; speed: number; running: boolean; stance: Stance; armHurt: boolean; }

export class Gun {
  def: WeaponDef; mode: FireMode; mags: Mag[]; loaded: Mag; bloom = 0; cooldown = 0;
  reloadLeft = 0; shellTimer = 0; spareShells = 0; pumping = 0;
  constructor(def: WeaponDef) {
    this.def = def; this.mode = def.modes[0];
    this.loaded = { rounds: def.mag, est: false };
    this.mags = Array.from({ length: def.mags }, (_, i) => ({ rounds: i === def.mags - 1 ? Math.ceil(def.mag * 0.6) : def.mag, est: true }));
    this.spareShells = def.perShell ? 18 : 0;
  }
  /** A gun loaded from the rounds you carry: one in the gun, the rest into spare mags (up to the gun's pouch count). Returns the gun and rounds used. */
  static fromRounds(def: WeaponDef, rounds: number): { gun: Gun; used: number } {
    const g = new Gun(def);
    if (def.perShell) { g.loaded = { rounds: Math.min(def.mag, rounds), est: false }; g.spareShells = Math.max(0, rounds - g.loaded.rounds); return { gun: g, used: rounds }; }
    let left = rounds; g.loaded = { rounds: Math.min(def.mag, left), est: false }; left -= g.loaded.rounds;
    g.mags = [];
    for (let i = 0; i < def.mags && left > 0; i++) { const r = Math.min(def.mag, left); g.mags.push({ rounds: r, est: true }); left -= r; }
    return { gun: g, used: rounds - left };
  }
  /** Rounds still in the gun and its mags (handed back to your kit at the end of a raid). */
  totalRounds() { return this.loaded.rounds + this.mags.reduce((t, m) => t + m.rounds, 0) + this.spareShells; }
  /** Picked-up ammo goes into the emptiest mags first, then new mags; returns rounds that didn't fit. */
  topUp(n: number): number {
    if (this.def.perShell) { this.spareShells += n; return 0; }
    const mags = [...this.mags].sort((a, b) => a.rounds - b.rounds);
    for (const m of mags) { const mv = Math.min(this.def.mag - m.rounds, n); m.rounds += mv; n -= mv; m.est = true; if (!n) return 0; }
    while (n > 0 && this.mags.length < this.def.mags) { const r = Math.min(this.def.mag, n); this.mags.push({ rounds: r, est: true }); n -= r; }
    return n;
  }
  get reloading() { return this.reloadLeft > 0 || this.shellTimer > 0; }
  /** X key: cycle through the modes this gun actually has. Returns false if it only has one. */
  cycleMode(): boolean {
    if (this.def.modes.length < 2) return false;
    this.mode = this.def.modes[(this.def.modes.indexOf(this.mode) + 1) % this.def.modes.length]; return true;
  }
  /** Current cone half-angle in degrees. */
  spread(c: SpreadCtx): number {
    const d = this.def;
    let s = d.hip + (d.ads - d.hip) * c.ads;
    s += d.moveSpread * Math.min(1, c.speed / 1.5) * (1 - 0.5 * c.ads) + (c.running ? d.moveSpread * 2.5 : 0);
    s *= c.stance === 'crouch' ? 0.8 : c.stance === 'prone' ? 0.6 : 1;
    if (c.armHurt) s *= 1.35;
    return s + this.bloom * (1 - 0.45 * c.ads);
  }
  canFire(): boolean { return this.cooldown <= 0 && this.pumping <= 0 && !this.reloadLeft && this.loaded.rounds > 0; }
  /**
   * Fire once. rand() must return 0..1. Returns the angle offsets (radians) of each projectile, or null on an empty click.
   * Firing interrupts shell-by-shell loading.
   */
  fire(c: SpreadCtx, rand: () => number): number[] | null {
    if (this.cooldown > 0 || this.pumping > 0 || this.reloadLeft > 0) return [];
    if (this.loaded.rounds <= 0) { this.cooldown = 0.25; return null; }
    this.shellTimer = 0;
    const half = (this.spread(c) * Math.PI) / 180;
    this.loaded.rounds--;
    this.cooldown = 60 / this.def.rpm;
    if (this.def.modes[0] === 'PUMP' || this.def.modes[0] === 'BOLT') this.pumping = 60 / this.def.rpm;
    this.bloom = Math.min(this.def.bloomMax, this.bloom + this.def.bloom * (1 - 0.4 * c.ads));
    const out: number[] = [];
    const centre = (rand() * 2 - 1) * half * 0.6;   // the whole shot wanders within the cone…
    for (let i = 0; i < this.def.pellets; i++) out.push(this.def.pellets > 1 ? centre * 0.3 + (rand() * 2 - 1) * half : centre + (rand() * 2 - 1) * half * 0.4);   // …and pellets fan out
    return out;
  }
  update(dt: number, trigger: boolean) {
    this.cooldown -= dt; this.pumping = Math.max(0, this.pumping - dt);
    if (!trigger || this.mode !== 'AUTO') this.bloom = Math.max(0, this.bloom - this.def.recover * dt * (this.cooldown < -0.15 ? 1 : 0.35));
    if (this.reloadLeft > 0) { this.reloadLeft -= dt; if (this.reloadLeft <= 0) { this.reloadLeft = 0; this.swapMag(); } }
    if (this.shellTimer > 0) {
      this.shellTimer -= dt;
      if (this.shellTimer <= 0) {
        this.loaded.rounds++; this.spareShells--;
        this.shellTimer = this.loaded.rounds < this.def.mag && this.spareShells > 0 ? this.def.perShell! : 0;
      }
    }
  }
  /** R: tactical reload (fullest spare mag in, partial mag back into the rig) or start loading shells. */
  reload(): boolean {
    if (this.reloading) return false;
    if (this.def.perShell) {
      if (this.loaded.rounds >= this.def.mag || this.spareShells <= 0) return false;
      this.shellTimer = this.def.perShell; return true;
    }
    if (!this.mags.length) return false;
    this.reloadLeft = this.def.reload * (this.loaded.rounds === 0 ? 1.15 : 1); return true;
  }
  private swapMag() {
    let best = 0; this.mags.forEach((m, i) => { if (m.rounds > this.mags[best].rounds) best = i; });
    const next = this.mags.splice(best, 1)[0];
    if (this.loaded.rounds > 0) this.mags.push({ rounds: this.loaded.rounds, est: true });
    this.loaded = next;
  }
  /** T: check the loaded mag. Returns the Tarkov-style estimate. */
  check(): string {
    this.loaded.est = false;
    const f = this.loaded.rounds / this.def.mag;
    return f >= 0.95 ? 'full' : f >= 0.7 ? 'nearly full' : f >= 0.4 ? 'about half' : f > 0.12 ? 'less than half' : f > 0 ? 'almost empty' : 'empty';
  }
  /** Damage multiplier with range falloff. */
  falloff(dist: number): number {
    const [a, b] = this.def.falloff;
    return dist <= a ? 1 : dist >= b ? 0.35 : 1 - 0.65 * ((dist - a) / (b - a));
  }
}
