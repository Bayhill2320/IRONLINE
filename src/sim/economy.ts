// Trader stock and prices (drift a little each raid, settle back), selling, and loot tables.
import { Cat, ITEMS, item, ItemDef, Trader } from '../data/items';
import { makeRng } from '../core/rng';
import { mk, Stack } from './inventory';
import { Profile, stashAdd, tierOf } from './profile';

const h = (s: string) => { let x = 2166136261; for (const c of s) x = Math.imul(x ^ c.charCodeAt(0), 16777619); return x >>> 0; };
/** Price drift for an item on a given raid count: ±15%, eased so it trends over a few raids. */
export function drift(id: string, raids: number): number {
  const a = ((h(id + Math.floor(raids / 3)) % 1000) / 1000 - 0.5) * 0.3, b = ((h(id + (Math.floor(raids / 3) + 1)) % 1000) / 1000 - 0.5) * 0.3;
  const t = (raids % 3) / 3; return a * (1 - t) + b * t;
}
export const buyPrice = (d: ItemDef, raids: number) => Math.max(1, Math.round(d.value * (1 + drift(d.id, raids)) * (d.cat === 'ammo' ? 1 : 1)));
const SELL_K: Partial<Record<Cat, number>> = { valuable: 0.6, task: 0.5, cash: 1 };
export const sellPrice = (s: Stack, raids: number) => {
  const d = item(s.id), per = d.uses && d.uses > 1 ? s.n / d.uses : s.n;
  return Math.round(d.value * (SELL_K[d.cat] ?? 0.45) * (1 + drift(d.id, raids) * 0.5) * per) + Object.values(s.mods ?? {}).reduce((t, m) => t + (m ? Math.round(item(m).value * 0.45) : 0), 0);
};
/** A 7-raid price history for the trend line. */
export const trend = (id: string, raids: number) => Array.from({ length: 7 }, (_, i) => drift(id, Math.max(0, raids - 6 + i)));

export interface Offer { d: ItemDef; price: number; locked: boolean; tier: number; lot: number }
export function stock(p: Profile, by: Trader): Offer[] {
  const t = tierOf(p.rep[by]);
  return Object.values(ITEMS).filter((d) => d.sold?.by === by).map((d) => ({ d, tier: d.sold!.tier, locked: d.sold!.tier > t,
    lot: d.cat === 'ammo' ? 30 : 1, price: buyPrice(d, p.raids) * (d.cat === 'ammo' ? 30 : 1) })).sort((a, b) => a.tier - b.tier || a.d.value - b.d.value);
}
export function buy(p: Profile, o: Offer): string | null {
  if (o.locked) return `Needs ${o.d.sold!.by} tier ${o.tier}`;
  if (p.bank < o.price) return 'Not enough money';
  const left = stashAdd(p, mk(o.d.id, o.lot)); if (left) return 'Stash is full';
  p.bank -= o.price; return null;
}
/** Sell a stack from the stash; selling builds a little reputation with whoever buys it. */
export function sell(p: Profile, idx: number, to: Trader): number {
  const s = p.stash[idx]; if (!s) return 0;
  const cash = sellPrice(s, p.raids); p.stash[idx] = null; p.bank += cash; p.rep[to] += Math.min(15, Math.round(cash / 500));
  return cash;
}

// --------------------------------------------------------------------- loot tables
export type LootKind = 'register' | 'drawer' | 'shelf_hw' | 'store_hw' | 'shelf_drug' | 'back_drug' | 'trunk' | 'dumpster' | 'body'
  | 'safe' | 'shelf' | 'deposit' | 'wardrobe' | 'pantry' | 'military' | 'fuel' | 'locked';
const T: Record<LootKind, { rolls: [number, number]; table: [string, number, [number, number]][] }> = {
  register: { rolls: [1, 2], table: [['cash', 5, [40, 260]], ['v_cigs', 2, [1, 3]], ['v_ring', 1, [1, 1]]] },
  drawer: { rolls: [1, 3], table: [['v_phone', 3, [1, 1]], ['v_watch', 2, [1, 1]], ['bandage', 3, [1, 2]], ['cash', 3, [20, 120]], ['a9', 2, [8, 24]], ['v_cigs', 2, [1, 2]], ['painkillers', 1, [4, 4]]] },
  shelf_hw: { rolls: [1, 3], table: [['v_tools', 2, [1, 1]], ['t_nails', 4, [1, 1]], ['v_battery', 1, [1, 1]], ['l_light', 1, [1, 1]], ['v_whiskey', 1, [1, 1]]] },
  store_hw: { rolls: [2, 3], table: [['t_nails', 6, [1, 1]], ['v_tools', 2, [1, 1]], ['pk_sack', 1, [1, 1]]] },
  shelf_drug: { rolls: [1, 3], table: [['bandage', 5, [1, 3]], ['painkillers', 4, [4, 4]], ['tourniquet', 2, [1, 1]], ['splint', 2, [1, 1]], ['v_cigs', 1, [1, 2]]] },
  back_drug: { rolls: [2, 3], table: [['t_meds', 6, [1, 1]], ['surgical', 1, [2, 2]], ['painkillers', 2, [4, 4]], ['tourniquet', 2, [1, 1]]] },
  trunk: { rolls: [1, 2], table: [['t_fuel', 3, [1, 1]], ['t_plugs', 3, [1, 2]], ['v_tools', 1, [1, 1]], ['v_battery', 1, [1, 1]], ['v_whiskey', 1, [1, 1]], ['a12', 1, [6, 12]]] },
  dumpster: { rolls: [0, 2], table: [['v_cigs', 2, [1, 2]], ['v_phone', 1, [1, 1]], ['v_whiskey', 1, [1, 1]], ['bandage', 1, [1, 1]]] },
  body: { rolls: [0, 0], table: [] },
  // 0.5: the rest of the valley
  safe: { rolls: [1, 3], table: [['cash', 6, [200, 900]], ['v_ring', 2, [1, 2]], ['v_watch', 2, [1, 1]], ['v_intel', 1, [1, 1]], ['a9', 1, [12, 30]]] },
  shelf: { rolls: [0, 2], table: [['v_tools', 2, [1, 1]], ['v_battery', 2, [1, 1]], ['bandage', 2, [1, 2]], ['v_cigs', 2, [1, 2]], ['t_nails', 1, [1, 1]], ['v_whiskey', 1, [1, 1]]] },
  deposit: { rolls: [0, 2], table: [['cash', 5, [80, 600]], ['v_ring', 3, [1, 1]], ['v_watch', 3, [1, 1]], ['v_intel', 1, [1, 1]]] },
  wardrobe: { rolls: [0, 2], table: [['pk_sack', 2, [1, 1]], ['h_beanie', 2, [1, 1]], ['v_watch', 1, [1, 1]], ['cash', 2, [20, 80]], ['bandage', 1, [1, 1]]] },
  pantry: { rolls: [0, 2], table: [['v_whiskey', 2, [1, 1]], ['v_cigs', 2, [1, 2]], ['painkillers', 1, [4, 4]], ['bandage', 1, [1, 1]]] },
  military: { rolls: [1, 3], table: [['a762', 5, [20, 60]], ['a556', 3, [20, 60]], ['frag', 2, [1, 1]], ['smoke', 1, [1, 1]], ['bandage', 2, [1, 2]], ['tourniquet', 1, [1, 1]], ['v_intel', 2, [1, 1]], ['v_radio', 1, [1, 1]], ['ar_carrier', 1, [1, 1]], ['h_steel', 1, [1, 1]]] },
  fuel: { rolls: [1, 2], table: [['t_fuel', 5, [1, 1]], ['t_plugs', 2, [1, 2]], ['v_tools', 1, [1, 1]]] },
  // 0.6.8: whatever someone thought was worth locking a door over
  locked: { rolls: [2, 4], table: [['cash', 5, [250, 1200]], ['v_ring', 3, [1, 2]], ['v_watch', 3, [1, 1]], ['v_intel', 3, [1, 1]], ['surgical', 2, [1, 1]], ['a556', 2, [30, 60]],
    ['a762', 2, [30, 60]], ['frag', 2, [1, 2]], ['o_holo', 1, [1, 1]], ['o_lpvo', 1, [1, 1]], ['m_supp', 1, [1, 1]], ['x_laser', 1, [1, 1]], ['nv_g2', 1, [1, 1]], ['lockpick', 1, [1, 1]]] },
};
export function rollLoot(kind: LootKind, seed: number): Stack[] {
  const r = makeRng(seed), t = T[kind], n = t.rolls[0] + Math.floor(r() * (t.rolls[1] - t.rolls[0] + 1)), out: Stack[] = [];
  const total = t.table.reduce((s, x) => s + x[1], 0);
  for (let i = 0; i < n; i++) {
    let x = r() * total; const pick = t.table.find((e) => (x -= e[1]) < 0)!;
    const q = pick[2][0] + Math.floor(r() * (pick[2][1] - pick[2][0] + 1));
    out.push(mk(pick[0], q, { found: true }));
  }
  return out;
}
/** What a Coalition rifleman carries (also what you can strip off him). */
export function coalitionKit(seed: number) {
  const r = makeRng(seed);
  const equip = { primary: mk('sv47', 1, { found: true }), helmet: mk('h_steel', 1, { found: true }), armor: mk(r() < 0.5 ? 'ar_heavy' : 'ar_carrier', 1, { found: true }),
    rig: mk('rig_light', 1, { found: true }), ...(r() < 0.4 ? { pack: mk('pk_ruck', 1, { found: true }) } : {}) };
  const items = [mk('a762', 30 + Math.floor(r() * 60), { found: true }), mk('bandage', 1 + Math.floor(r() * 2), { found: true })];
  if (r() < 0.35) items.push(mk('v_intel', 1, { found: true }));
  if (r() < 0.5) items.push(mk('cash', 50 + Math.floor(r() * 400), { found: true }));
  if (r() < 0.25) items.push(mk('v_cigs', 2, { found: true }));
  return { equip, items };
}
export { stashAdd };
