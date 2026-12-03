// The body: 7 zones with their own HP, bleeds, fractures and pain, and the meds that treat them. Pure and testable.
export type Zone = 'head' | 'thorax' | 'stomach' | 'larm' | 'rarm' | 'lleg' | 'rleg';
export const ZONES: Zone[] = ['head', 'thorax', 'stomach', 'larm', 'rarm', 'lleg', 'rleg'];
export const ZONE_HP: Record<Zone, number> = { head: 35, thorax: 85, stomach: 70, larm: 60, rarm: 60, lleg: 65, rleg: 65 };
export const LIMBS: Zone[] = ['larm', 'rarm', 'lleg', 'rleg'];
export const BLEED = { light: 0.7, heavy: 2.2 };   // HP per second

export interface Bleed { zone: Zone; heavy: boolean }
export interface Body {
  hp: Record<Zone, number>; bleeds: Bleed[]; fractures: Zone[];
  pain: number;           // 0..1, from fractures, blacked-out limbs and fresh wounds
  painkiller: number;     // seconds left
  dead: boolean;
}
export const newBody = (): Body => ({ hp: { ...ZONE_HP }, bleeds: [], fractures: [], pain: 0, painkiller: 0, dead: false });

/** Random hit location for a shot that reached the body (thorax-heavy, like centre-mass fire). */
export function hitZone(r: number): Zone {
  return r < 0.07 ? 'head' : r < 0.42 ? 'thorax' : r < 0.55 ? 'stomach' : r < 0.67 ? 'larm' : r < 0.79 ? 'rarm' : r < 0.9 ? 'lleg' : 'rleg';
}

/** Apply damage to a zone. A blacked-out limb or stomach passes further damage on to the rest of the body. */
export function damage(b: Body, zone: Zone, dmg: number, rand: () => number, o: { bleed?: number; fracture?: number } = {}) {
  if (b.dead || dmg <= 0) return;
  let left = dmg;
  if (b.hp[zone] > 0) { const after = b.hp[zone] - dmg; b.hp[zone] = Math.max(0, after); left = after < 0 ? -after : 0; }
  if (left > 0) {
    if (zone === 'head' || zone === 'thorax') { b.hp[zone] = 0; }
    else {
      // spread over the other living zones (thorax takes the most)
      b.hp.thorax = Math.max(0, b.hp.thorax - left * 0.4);
      for (const z of ZONES) if (z !== zone && z !== 'thorax' && z !== 'head' && b.hp[z] > 0) b.hp[z] = Math.max(0, b.hp[z] - left * 0.12);
    }
  }
  const bc = o.bleed ?? 0.6;
  if (rand() < bc) {
    const heavy = dmg > 28 && rand() < 0.55;
    const ex = b.bleeds.find((x) => x.zone === zone);
    if (!ex) b.bleeds.push({ zone, heavy }); else if (heavy) ex.heavy = true;
  }
  if (LIMBS.includes(zone) && rand() < (o.fracture ?? (dmg > 30 ? 0.3 : 0.1)) && !b.fractures.includes(zone)) b.fractures.push(zone);
  b.pain = Math.min(1, b.pain + dmg / 60);
  check(b);
}
function check(b: Body) { if (b.hp.head <= 0 || b.hp.thorax <= 0) b.dead = true; }

/** Time passes: bleeds drain HP, pain settles toward what your injuries justify. */
export function tick(b: Body, dt: number) {
  if (b.dead) return;
  for (const bl of b.bleeds) {
    const amt = (bl.heavy ? BLEED.heavy : BLEED.light) * dt;
    if (b.hp[bl.zone] > 0) b.hp[bl.zone] = Math.max(0, b.hp[bl.zone] - amt);
    else b.hp.thorax = Math.max(0, b.hp.thorax - amt * 0.6);
  }
  b.painkiller = Math.max(0, b.painkiller - dt);
  const base = Math.min(1, b.fractures.length * 0.35 + LIMBS.filter((z) => b.hp[z] <= 0).length * 0.3 + (1 - b.hp.thorax / ZONE_HP.thorax) * 0.3);
  b.pain += (base - b.pain) * Math.min(1, dt * 0.25);
  check(b);
}

/** How much pain you actually feel (painkillers mask it). */
export const felt = (b: Body) => (b.painkiller > 0 ? b.pain * 0.15 : b.pain);
export const legsHurt = (b: Body) => b.fractures.some((z) => z === 'lleg' || z === 'rleg') || b.hp.lleg <= 0 || b.hp.rleg <= 0;
export const armsHurt = (b: Body) => b.fractures.some((z) => z === 'larm' || z === 'rarm') || b.hp.larm <= 0 || b.hp.rarm <= 0;

// ------------------------------------------------------------------------- meds
export type MedId = 'bandage' | 'tourniquet' | 'splint' | 'painkillers' | 'surgical';
export interface MedDef { id: MedId; key: string; name: string; time: number; uses: number }
export const MEDS: MedDef[] = [
  { id: 'bandage', key: '4', name: 'Bandage', time: 3, uses: 3 },
  { id: 'tourniquet', key: '5', name: 'Tourniquet', time: 2.5, uses: 2 },
  { id: 'splint', key: '6', name: 'Splint', time: 4, uses: 1 },
  { id: 'painkillers', key: '7', name: 'Painkillers', time: 2, uses: 4 },
  { id: 'surgical', key: '8', name: 'Surgical kit', time: 12, uses: 1 },
];
export const MED = Object.fromEntries(MEDS.map((m) => [m.id, m])) as Record<MedId, MedDef>;

/** Why a med can't be used right now (or null if it can). */
export function cantUse(b: Body, id: MedId): string | null {
  if (id === 'bandage' && !b.bleeds.some((x) => !x.heavy)) return b.bleeds.length ? 'Heavy bleed: use a tourniquet' : 'No light bleed';
  if (id === 'tourniquet' && !b.bleeds.some((x) => x.heavy)) return 'No heavy bleed';
  if (id === 'splint' && !b.fractures.length) return 'No fracture';
  if (id === 'surgical' && !ZONES.some((z) => z !== 'head' && z !== 'thorax' && b.hp[z] <= 0)) return 'Nothing blacked out';
  return null;
}
/** The treatment lands: returns a short line for the HUD. */
export function apply(b: Body, id: MedId): string {
  const order = (z: Zone) => (z === 'thorax' ? 0 : z === 'stomach' ? 1 : 2);
  if (id === 'bandage') { const i = b.bleeds.findIndex((x) => !x.heavy); if (i >= 0) { const z = b.bleeds[i].zone; b.bleeds.splice(i, 1); return `Bandaged ${NAMES[z]}`; } }
  if (id === 'tourniquet') { const hs = b.bleeds.filter((x) => x.heavy).sort((a, c) => order(a.zone) - order(c.zone)); if (hs.length) { b.bleeds.splice(b.bleeds.indexOf(hs[0]), 1); return `Heavy bleed stopped · ${NAMES[hs[0].zone]}`; } }
  if (id === 'splint') { const z = b.fractures.shift(); if (z) return `Splinted ${NAMES[z]}`; }
  if (id === 'painkillers') { b.painkiller = 120; return 'Painkillers · 2 min'; }
  if (id === 'surgical') { const z = ZONES.find((q) => q !== 'head' && q !== 'thorax' && b.hp[q] <= 0); if (z) { b.hp[z] = Math.round(ZONE_HP[z] * 0.35); b.bleeds = b.bleeds.filter((x) => x.zone !== z); return `Patched up ${NAMES[z]}`; } }
  return '';
}
export const NAMES: Record<Zone, string> = { head: 'head', thorax: 'chest', stomach: 'stomach', larm: 'left arm', rarm: 'right arm', lleg: 'left leg', rleg: 'right leg' };
