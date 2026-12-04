// What you carry: equipped slots plus pockets, rig, backpack and a small secure pouch.
// Every container is a row of slots; each slot holds one stack. Pure and testable.
import { AttachSlot, ITEMS, item } from '../data/items';
import { isSidearm, WEAPONS } from '../data/weapons';

export interface Stack { uid: number; id: string; n: number; mods?: Partial<Record<AttachSlot, string>>; found?: boolean; ins?: 'premium' | 'cheap' }
export type Equip = 'primary' | 'pistol' | 'melee' | 'helmet' | 'armor' | 'rig' | 'pack';
export type Box = 'pockets' | 'rig' | 'pack' | 'secure';
export interface Kit { equip: Partial<Record<Equip, Stack>>; pockets: (Stack | null)[]; rig: (Stack | null)[]; pack: (Stack | null)[]; secure: (Stack | null)[] }
export const EQUIP_CAT: Record<Equip, string> = { primary: 'weapon', pistol: 'weapon', melee: 'melee', helmet: 'helmet', armor: 'armor', rig: 'rig', pack: 'pack' };

let uidN = Date.now() % 1e6;
export const uid = () => ++uidN;
/** Is a special weapon (LMG) in the primary slot? Then there's no melee slot. */
export const specialEquipped = (k: Kit) => !!k.equip.primary && !!WEAPONS[item(k.equip.primary.id).gun!]?.special;
export const mk = (id: string, n = 1, extra: Partial<Stack> = {}): Stack => ({ uid: uid(), id, n: Math.max(1, n), ...extra });
export const emptyKit = (): Kit => ({ equip: {}, pockets: [null, null, null, null], rig: [], pack: [], secure: [null, null] });
export const maxStack = (id: string) => ITEMS[id]?.stack ?? (ITEMS[id]?.uses && ITEMS[id].uses! > 1 ? 1 : 1);

/** Resize the rig / pack rows to match what's equipped; returns stacks that no longer fit. */
export function fitBoxes(k: Kit): Stack[] {
  const spill: Stack[] = [];
  for (const [box, eq] of [['rig', 'rig'], ['pack', 'pack']] as [Box, Equip][]) {
    const want = k.equip[eq] ? item(k.equip[eq]!.id).slots ?? 0 : 0, row = k[box];
    while (row.length > want) { const s = row.pop(); if (s) spill.push(s); }
    while (row.length < want) row.push(null);
  }
  return spill;
}

/** Quick-access boxes (usable mid-fight): pockets and rig. */
export const QUICK: Box[] = ['rig', 'pockets'];
export const ALL: Box[] = ['rig', 'pockets', 'pack', 'secure'];

export function stacks(k: Kit, boxes: Box[] = ALL): Stack[] { return boxes.flatMap((b) => k[b].filter((s): s is Stack => !!s)); }
export function count(k: Kit, id: string, boxes: Box[] = ALL) { return stacks(k, boxes).filter((s) => s.id === id).reduce((t, s) => t + s.n, 0); }

/** Put a stack into the kit (merging first, then free slots in order). Returns what didn't fit (or null). */
export function add(k: Kit, s: Stack, boxes: Box[] = ['rig', 'pockets', 'pack']): Stack | null {
  const cap = maxStack(s.id);
  if (cap > 1) for (const b of boxes) for (const t of k[b]) {
    if (t && t.id === s.id && t.n < cap) { const mv = Math.min(cap - t.n, s.n); t.n += mv; s.n -= mv; if (!s.n) return null; }
  }
  for (const b of boxes) { const row = k[b]; for (let i = 0; i < row.length; i++) if (!row[i]) {
    const part = s.n > cap ? { ...s, uid: uid(), n: cap } : s; row[i] = part; if (part === s) return null; s.n -= cap;
  } }
  return s.n > 0 ? s : null;
}
/** Take up to n of an item (from the given boxes, rig first). Returns how many were taken. */
export function take(k: Kit, id: string, n: number, boxes: Box[] = ALL): number {
  let got = 0;
  for (const b of boxes) { const row = k[b]; for (let i = 0; i < row.length && got < n; i++) {
    const s = row[i]; if (!s || s.id !== id) continue;
    const mv = Math.min(s.n, n - got); s.n -= mv; got += mv; if (s.n <= 0) row[i] = null;
  } }
  return got;
}
/** Remove one specific stack from wherever it is. */
export function removeStack(k: Kit, u: number): Stack | null {
  for (const e of Object.keys(k.equip) as Equip[]) if (k.equip[e]?.uid === u) { const s = k.equip[e]!; delete k.equip[e]; fitBoxes(k); return s; }
  for (const b of ALL) { const i = k[b].findIndex((s) => s?.uid === u); if (i >= 0) { const s = k[b][i]!; k[b][i] = null; return s; } }
  return null;
}
/** Equip a stack into a slot; returns whatever was there plus anything that spilled out of a smaller rig/pack. */
export function equip(k: Kit, slot: Equip, s: Stack): Stack[] {
  const d = item(s.id), out: Stack[] = [];
  if (d.cat !== EQUIP_CAT[slot]) return [s];
  if (slot === 'pistol' && !isSidearm(d.gun)) return [s];
  if (slot === 'primary' && isSidearm(d.gun)) return [s];
  if (slot === 'melee' && specialEquipped(k)) return [s];                       // a special weapon leaves no room for melee
  if (k.equip[slot]) out.push(k.equip[slot]!);
  if (slot === 'primary' && WEAPONS[d.gun!]?.special && k.equip.melee) { out.push(k.equip.melee); delete k.equip.melee; }
  k.equip[slot] = s;
  for (const sp of fitBoxes(k)) { const left = add(k, sp); if (left) out.push(left); }
  return out;
}

export function weight(k: Kit): number {
  const all = [...Object.values(k.equip).filter(Boolean) as Stack[], ...stacks(k)];
  let kg = 0;
  for (const s of all) {
    const d = item(s.id); if (!d) continue;
    kg += d.uses && d.uses > 1 ? d.kg : d.kg * s.n;
    for (const m of Object.values(s.mods ?? {})) if (m) kg += item(m).kg;
  }
  return Math.round(kg * 10) / 10;
}
/** Carry limit and how weight slows you: under 75% nothing; above that speed and stamina suffer. */
export const CARRY = 32;
export const burden = (k: Kit) => Math.max(0, (weight(k) / CARRY - 0.75) / 0.5);   // 0 = fine, 1 = badly overloaded

export const value = (s: Stack) => { const d = item(s.id); return d ? (d.uses && d.uses > 1 ? Math.round(d.value * s.n / d.uses) : d.value * s.n) + Object.values(s.mods ?? {}).reduce((t, m) => t + (m ? item(m).value : 0), 0) : 0; };
export const kitValue = (k: Kit) => [...Object.values(k.equip).filter(Boolean) as Stack[], ...stacks(k)].reduce((t, s) => t + value(s), 0);
export const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
