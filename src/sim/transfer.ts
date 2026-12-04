// Moving items between your kit and whatever you're looting (a body, a container, the ground).
// Locations are strings: "equip:helmet", "rig:3", "pack:0", "pockets:1", "secure:0", "loot:5", "lootEquip:armor".
import { item } from '../data/items';
import { isSidearm } from '../data/weapons';
import { add, Box, EQUIP_CAT, Equip, fitBoxes, Kit, maxStack, specialEquipped, Stack } from './inventory';

export interface Loot { name: string; kind: 'container' | 'body' | 'ground'; items: (Stack | null)[]; equip?: Partial<Record<Equip, Stack>>; x: number; y: number; searched?: boolean }

function get(k: Kit, L: Loot | null, loc: string): Stack | null {
  const [w, i] = loc.split(':');
  if (w === 'equip') return k.equip[i as Equip] ?? null;
  if (w === 'loot') return L?.items[+i] ?? null;
  if (w === 'lootEquip') return L?.equip?.[i as Equip] ?? null;
  return (k[w as Box] ?? [])[+i] ?? null;
}
function set(k: Kit, L: Loot | null, loc: string, s: Stack | null) {
  const [w, i] = loc.split(':');
  if (w === 'equip') { if (s) k.equip[i as Equip] = s; else delete k.equip[i as Equip]; return; }
  if (w === 'loot') { if (L) L.items[+i] = s; return; }
  if (w === 'lootEquip') { if (L?.equip) { if (s) L.equip[i as Equip] = s; else delete L.equip[i as Equip]; } return; }
  k[w as Box][+i] = s;
}
/** Can this stack go in this location? */
export function fits(loc: string, s: Stack): boolean {
  const [w, i] = loc.split(':'), d = item(s.id);
  if (w === 'equip' || w === 'lootEquip') {
    if (d.cat !== EQUIP_CAT[i as Equip]) return false;
    if (i === 'pistol') return isSidearm(d.gun);
    if (i === 'primary') return !isSidearm(d.gun);
    return true;
  }
  if (w === 'secure') return d.cat !== 'weapon' && d.cat !== 'armor' && d.cat !== 'pack' && d.cat !== 'rig';
  if (w === 'rig' || w === 'pockets') return !['weapon', 'armor', 'pack', 'rig', 'helmet'].includes(d.cat) || (d.cat === 'weapon' && isSidearm(d.gun));
  return true;
}
/** Drop something into the loot pile (first free slot, growing for ground piles). */
export function toLoot(L: Loot, s: Stack) {
  const i = L.items.indexOf(null); if (i >= 0) L.items[i] = s; else L.items.push(s);
}
/** Move (or swap / merge) an item. Things that spill out of a smaller rig or pack land in the loot. Returns a message on failure. */
export function move(k: Kit, L: Loot | null, from: string, to: string): string | null {
  if (from === to) return null;
  const s = get(k, L, from), t = get(k, L, to);
  if (!s) return null;
  if (!fits(to, s)) return `${item(s.id).name} doesn't go there`;
  if (to === 'equip:melee' && specialEquipped(k)) return 'A special weapon leaves no room for melee';
  if (t && t.id === s.id && maxStack(s.id) > 1 && !to.startsWith('equip')) {
    const mv = Math.min(maxStack(s.id) - t.n, s.n); t.n += mv; s.n -= mv; if (!s.n) set(k, L, from, null); return null;
  }
  if (t && !fits(from, t)) return `No room to swap`;
  set(k, L, to, s); set(k, L, from, t);
  const spill = fitBoxes(k);
  if (specialEquipped(k) && k.equip.melee) { spill.push(k.equip.melee); delete k.equip.melee; }   // the LMG takes the melee slot too
  for (const sp of spill) { if (L) toLoot(L, sp); else { const left = add(k, sp); if (left) toLoot({ name: '', kind: 'ground', items: [], x: 0, y: 0 }, left); } }
  return null;
}
/** Shift-click: send a stack across to the other side. */
export function quickMove(k: Kit, L: Loot | null, from: string): string | null {
  const s = get(k, L, from); if (!s) return null;
  if (from.startsWith('loot')) {
    const d = item(s.id), slot = (Object.keys(EQUIP_CAT) as Equip[]).find((e) => !k.equip[e] && fits(`equip:${e}`, s));
    if (slot && ['helmet', 'armor', 'rig', 'pack', 'weapon', 'melee'].includes(d.cat)) return move(k, L, from, `equip:${slot}`);
    const left = add(k, s); set(k, L, from, left); return left ? 'No room' : null;
  }
  if (!L) return 'Nothing to put it in';
  set(k, L, from, null); toLoot(L, s); fitBoxes(k); return null;
}
/** F: take everything you can fit. */
export function takeAll(k: Kit, L: Loot): number {
  let n = 0;
  for (let i = 0; i < L.items.length; i++) { const s = L.items[i]; if (!s) continue; const left = add(k, s); L.items[i] = left; if (!left) n++; }
  return n;
}
