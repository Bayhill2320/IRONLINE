// Weapon data. Each gun is tuned for a job so none is simply "better":
//  HX-4    all-rounder carbine, suppressed, controllable on auto
//  SV-47   hits harder and punches cover, but kicks and blooms fast on auto; loud
//  MX9-S   integrally suppressed SMG: best hip-fire and handling, weak against armour and walls
//  Model 12 pump shotgun: devastating up close, falls off hard past ~15 m, slow to reload shell by shell
//  Warden  7.62×51 marksman rifle: pinpoint when aimed, terrible from the hip, heavy, semi only
//  P19     sidearm: quick to draw and aim, weak
export type FireMode = 'SEMI' | 'AUTO' | 'PUMP';
export interface WeaponDef {
  id: string; name: string; caliber: string; slot: 'primary' | 'sidearm';
  modes: FireMode[]; rpm: number; mag: number; mags: number;
  reload: number; perShell?: number;           // seconds; perShell = shell-by-shell loading
  damage: number; pellets: number; pen: number; falloff: [number, number];   // full damage until a, 35% by b (metres)
  hip: number; ads: number; bloom: number; bloomMax: number; recover: number; moveSpread: number;   // degrees
  speed: number; turn: number; adsTime: number;   // handling multipliers / seconds
  kick: number; shake: number; loud: number;      // gun kick (px), camera shake, how far it's heard (m)
  suppressed: boolean; ammoName: string;
}

export const WEAPONS: Record<string, WeaponDef> = {
  hx4: { id: 'hx4', name: 'HX-4 CARBINE', caliber: '5.56×45', slot: 'primary', modes: ['SEMI', 'AUTO'], rpm: 780, mag: 30, mags: 4, reload: 2.4,
    damage: 34, pellets: 1, pen: 0.62, falloff: [120, 400], hip: 2.4, ads: 0.4, bloom: 0.32, bloomMax: 4.5, recover: 7, moveSpread: 1.4,
    speed: 1, turn: 1, adsTime: 0.28, kick: 5, shake: 0.0012, loud: 45, suppressed: true, ammoName: '5.56 FMJ' },
  sv47: { id: 'sv47', name: 'SV-47', caliber: '7.62×39', slot: 'primary', modes: ['SEMI', 'AUTO'], rpm: 620, mag: 30, mags: 4, reload: 2.8,
    damage: 44, pellets: 1, pen: 0.72, falloff: [90, 300], hip: 2.8, ads: 0.6, bloom: 0.62, bloomMax: 6, recover: 5.5, moveSpread: 1.6,
    speed: 0.97, turn: 0.95, adsTime: 0.32, kick: 8, shake: 0.0035, loud: 160, suppressed: false, ammoName: '7.62×39 FMJ' },
  mx9s: { id: 'mx9s', name: 'MX9-S', caliber: '9×19', slot: 'primary', modes: ['SEMI', 'AUTO'], rpm: 900, mag: 30, mags: 4, reload: 2.0,
    damage: 24, pellets: 1, pen: 0.3, falloff: [40, 120], hip: 1.5, ads: 0.75, bloom: 0.2, bloomMax: 3.2, recover: 9, moveSpread: 0.8,
    speed: 1.06, turn: 1.15, adsTime: 0.2, kick: 3, shake: 0.0008, loud: 25, suppressed: true, ammoName: '9×19 FMJ' },
  m12: { id: 'm12', name: 'MODEL 12', caliber: '12 ga', slot: 'primary', modes: ['PUMP'], rpm: 70, mag: 6, mags: 0, reload: 0, perShell: 0.55,
    damage: 13, pellets: 9, pen: 0.2, falloff: [12, 30], hip: 4.2, ads: 3.4, bloom: 0.6, bloomMax: 2, recover: 4, moveSpread: 0.6,
    speed: 0.98, turn: 1, adsTime: 0.3, kick: 11, shake: 0.0045, loud: 180, suppressed: false, ammoName: '00 buckshot' },
  warden: { id: 'warden', name: 'AR-68 WARDEN', caliber: '7.62×51', slot: 'primary', modes: ['SEMI'], rpm: 300, mag: 20, mags: 3, reload: 3.1,
    damage: 72, pellets: 1, pen: 0.88, falloff: [300, 800], hip: 4.0, ads: 0.15, bloom: 1.1, bloomMax: 5, recover: 4, moveSpread: 2.4,
    speed: 0.9, turn: 0.72, adsTime: 0.45, kick: 12, shake: 0.004, loud: 200, suppressed: false, ammoName: '7.62×51 M80' },
  p19: { id: 'p19', name: 'P19', caliber: '9×19', slot: 'sidearm', modes: ['SEMI'], rpm: 420, mag: 17, mags: 2, reload: 1.6,
    damage: 23, pellets: 1, pen: 0.28, falloff: [25, 80], hip: 2.0, ads: 0.9, bloom: 0.55, bloomMax: 4, recover: 8, moveSpread: 0.7,
    speed: 1.08, turn: 1.25, adsTime: 0.14, kick: 4, shake: 0.0012, loud: 110, suppressed: false, ammoName: '9×19 FMJ' },
};
export const PRIMARIES = ['hx4', 'sv47', 'mx9s', 'm12', 'warden'];

/** A gun's stats with its Gunsmith attachments applied. */
import type { AttachMods } from './items';
export function withMods(base: WeaponDef, mods: AttachMods[]): WeaponDef {
  const d = { ...base };
  for (const m of mods) {
    if (m.ads) d.ads = Math.max(0.08, d.ads + m.ads);
    if (m.hip) d.hip = Math.max(0.6, d.hip + m.hip);
    if (m.bloom) d.bloom = Math.max(0.05, d.bloom + m.bloom);
    if (m.kick) d.kick = Math.max(1, d.kick + m.kick);
    if (m.adsTime) d.adsTime = Math.max(0.1, d.adsTime + m.adsTime);
    if (m.loud) d.loud = Math.max(15, Math.round(d.loud * (1 + m.loud)));
    if (m.suppressed) d.suppressed = true;
  }
  return d;
}
