// The people in the valley besides you: who they are, what they wear and carry, and who shoots whom.
// Looks follow the Factions concept board: Coalition in Tsifra and steel; Militia in mismatched surplus and
// civilian kit (olive, M81, Flecktarn, Tigerstripe, caps, boonies, shemaghs); Drifters in hoods, gas masks,
// scrap vests and big loot sacks.
import { mk, Stack } from '../sim/inventory';
import type { Fac } from '../sim/ai';

export const FAC_NAME: Record<Fac, string> = { coalition: 'Coalition', militia: 'Militia', drifter: 'Drifter' };
/** Who fights whom. The Militia are wary of you (see `provoked`), not hostile. */
export function hostile(a: Fac, b: Fac | 'player', militiaProvoked = false): boolean {
  if (b === 'player') return a === 'militia' ? militiaProvoked : true;
  return a !== b;
}

export interface Member { equip: Record<string, Stack>; items: Stack[]; layers: string[]; gun: string; role: string }
const rng = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const pick = <T,>(r: () => number, a: T[]) => a[Math.floor(r() * a.length)];
const f = (id: string, n = 1) => mk(id, n, { found: true });

/** One member of a faction, with gear rolled inside the faction's style. `i` is their place in the group (0 = leader). */
export function rollMember(fac: Fac, i: number, seed: number): Member {
  const r = rng(seed * 7 + i * 131 + 17);
  if (fac === 'militia') {
    const leader = i === 0, gun = leader ? 'sv47' : pick(r, ['sv47', 'sv47', 'hx4_worn', 'm12', 'warden']);
    const top = pick(r, ['jacket_0', 'jacket_11', 'jacket_4', 'jacket_2', 'ctop1', 'ctop4']), legs = pick(r, ['pants_0', 'pants_11', 'pants_4', 'pants_2', 'cbot0']);
    const head = pick(r, ['hw_boonie_0', 'hw_boonie_11', 'hw_ballcap_11', 'hw_ballcap_13', 'hw_beanie', '']), face = r() < 0.4 ? 'fg3' : '';
    const equip: Record<string, Stack> = { primary: f(gun), rig: f('rig_light') };
    if (leader) { equip.armor = f('ar_carrier'); equip.pack = f('pk_assault'); }
    const items = [f(ammo(gun), 20 + Math.floor(r() * 40)), f('bandage', 1 + Math.floor(r() * 2))];
    if (r() < 0.5) items.push(f('cash', 40 + Math.floor(r() * 260)));
    if (r() < 0.3) items.push(f('v_cigs', 1));
    if (r() < 0.2) items.push(f('painkillers', 2));
    const layers = [pick(r, ['skin1', 'skin2', 'skin3', 'skin0']), pick(r, ['boot0', 'boot1']), legs, top, leader ? 'arm_carrier_11' : '', pick(r, ['ch0', 'ch2']),
      leader ? 'pk_assault_2' : '', `wpn_${gunArt(gun)}`, r() < 0.5 ? 'glove_0' : '', face, head];
    return { equip, items, layers: layers.filter(Boolean), gun: gunArt(gun), role: leader ? 'Militia cell leader' : 'Militia rifleman' };
  }
  if (fac === 'drifter') {
    const gun = pick(r, ['m12', 'm12', 'p19', 'mx9s', 'hx4_worn']);
    const equip: Record<string, Stack> = { primary: f(gun), pack: f('pk_sack') };
    if (r() < 0.5) equip.armor = f('ar_scrap');
    const items = [f(ammo(gun), 10 + Math.floor(r() * 30))];
    // they've been looting all raid: their sacks are worth checking
    for (let k = 0; k < 2 + Math.floor(r() * 3); k++) items.push(f(pick(r, ['v_cigs', 'v_tools', 't_nails', 'bandage', 'painkillers', 'v_intel', 'cash']), 1));
    if (r() < 0.6) items.push(f('cash', 80 + Math.floor(r() * 400)));
    const layers = [pick(r, ['skin0', 'skin1', 'skin2', 'skin3']), pick(r, ['boot0', 'boot1']), pick(r, ['cbot0', 'cbot4', 'pants_11']), pick(r, ['ctop2', 'ctop3', 'ctop9', 'ctop1']),
      equip.armor ? 'arm_scrap' : '', 'pk_sack', `wpn_${gunArt(gun)}`, r() < 0.55 ? 'fg4' : '', r() < 0.7 ? 'hw_hood' : 'hw_beanie'];
    return { equip, items, layers: layers.filter(Boolean), gun: gunArt(gun), role: 'Drifter' };
  }
  return { equip: {}, items: [], layers: [], gun: 'sv47', role: 'Coalition rifleman' };   // Coalition keep their own kit roller
}
const ammo = (gun: string) => ({ sv47: 'a762', hx4_worn: 'a556', hx4: 'a556', m12: 'a12', warden: 'a308', p19: 'a9', mx9s: 'a9' } as Record<string, string>)[gun] ?? 'a556';
/** The weapon art / stats id for a gun item. */
export const gunArt = (id: string) => (id === 'hx4_worn' ? 'hx4' : id);

/** What they shout at you (Militia warnings, Drifter taunts). */
export const MILITIA_WARN = ['"Keep walking, friend."', '"That\'s close enough."', '"Lower it. Now."', '"Turn around."'];
export const MILITIA_LAST = ['"Last warning!"', '"Back off or we drop you!"'];
