// Your profile between raids: bank, stash, kit, trader reputation, tasks, insurance. Saved in the browser,
// with export/import. Also the rules for what a raid costs and pays (deploy risk levels).
import { item, ITEMS, Trader } from '../data/items';
import { TASKS } from '../data/tasks';
import { add, clone, emptyKit, equip, fitBoxes, Kit, mk, Stack, stacks, value } from './inventory';

export type Risk = 'safe' | 'standard' | 'allin';
export const RISK: Record<Risk, { name: string; fee: number; mult: number; keepKit: boolean; insurance: boolean; secure: boolean; bonus: number; line: string }> = {
  safe: { name: 'SAFE', fee: 400, mult: 0.5, keepKit: true, insurance: false, secure: true, bonus: 0, line: 'Die and you keep the kit you brought. Lose only what you found. Entry fee; half the extract reward.' },
  standard: { name: 'STANDARD', fee: 0, mult: 1, keepKit: false, insurance: true, secure: true, bonus: 0, line: 'Die and you lose what you carry. Insured gear comes back. Secure pouch is kept.' },
  allin: { name: 'ALL IN', fee: 0, mult: 2, keepKit: false, insurance: false, secure: false, bonus: 2500, line: 'No insurance, no secure pouch. Lose everything if you die. Extract pays double plus a bonus.' },
};
export const STASH_LEVELS = [{ slots: 30, cost: 0, needs: [] as [string, number][] }, { slots: 45, cost: 4000, needs: [['t_nails', 2]] as [string, number][] },
  { slots: 60, cost: 9000, needs: [['v_tools', 1], ['t_nails', 3]] as [string, number][] }];
export const REP_TIERS = [0, 100, 250];
export const tierOf = (rep: number) => (rep >= REP_TIERS[2] ? 3 : rep >= REP_TIERS[1] ? 2 : 1) as 1 | 2 | 3;

export interface TaskState { state: 'active' | 'done'; progress: number }
export interface Profile {
  v: 1; bank: number; stash: (Stack | null)[]; stashLevel: number; kit: Kit;
  rep: Record<Trader, number>; tasks: Record<string, TaskState>;
  insured: { s: Stack; back: number; lossChance: number }[];
  raids: number; stats: { raids: number; extracts: number; deaths: number; kills: number };
  mail: string[];
  test?: boolean;   // test mode: everything unlocked; your real profile waits in a backup
}

/** The free kit the quartermaster hands you when you've lost every gun you own. */
export function starterKit(): Kit {
  const k = emptyKit();
  equip(k, 'primary', mk('hx4_worn')); equip(k, 'pistol', mk('p19')); equip(k, 'rig', mk('rig_light')); equip(k, 'helmet', mk('h_beanie'));
  add(k, mk('a556', 90)); add(k, mk('a9', 30)); add(k, mk('bandage', 3)); add(k, mk('tourniquet', 1)); add(k, mk('painkillers', 4));
  return k;
}
const isGun = (s: Stack | null | undefined) => !!s && item(s.id).cat === 'weapon';

export function newProfile(): Profile {
  const k = emptyKit();
  equip(k, 'primary', mk('hx4_worn')); equip(k, 'pistol', mk('p19')); equip(k, 'rig', mk('rig_light')); equip(k, 'helmet', mk('h_beanie'));
  add(k, mk('a556', 120)); add(k, mk('a9', 40)); add(k, mk('bandage', 3)); add(k, mk('painkillers', 4));
  const p: Profile = { v: 1, bank: 2500, stash: Array(STASH_LEVELS[0].slots).fill(null), stashLevel: 0, kit: k, rep: { doyle: 0, mae: 0, ruiz: 0, okafor: 0 },
    tasks: {}, insured: [], raids: 0, stats: { raids: 0, extracts: 0, deaths: 0, kills: 0 }, mail: [] };
  stashAdd(p, mk('tourniquet', 1)); stashAdd(p, mk('a556', 60)); stashAdd(p, mk('smoke', 1));
  for (const t of TASKS) if (!t.needs) p.tasks[t.id] = { state: 'active', progress: 0 };
  return p;
}

/** Add to the stash (merging stacks). Returns what didn't fit. */
export function stashAdd(p: Profile, s: Stack): Stack | null {
  const box = { equip: {}, pockets: [], rig: [], pack: p.stash, secure: [] } as unknown as Kit;
  return add(box, s, ['pack']);
}
export function stashCount(p: Profile, id: string) { return p.stash.filter((s) => s?.id === id).reduce((t, s) => t + s!.n, 0); }
export function stashTake(p: Profile, id: string, n: number) {
  let got = 0;
  for (let i = 0; i < p.stash.length && got < n; i++) { const s = p.stash[i]; if (!s || s.id !== id) continue; const mv = Math.min(s.n, n - got); s.n -= mv; got += mv; if (!s.n) p.stash[i] = null; }
  return got;
}

// --------------------------------------------------------------------- test mode
const BACKUP = 'ironline.profile.backup';
/** Every item in the game, a full stack of each (two of every gun and piece of gear). */
export function fillTest(p: Profile) {
  p.bank = 10_000_000; for (const t of Object.keys(p.rep) as Trader[]) p.rep[t] = 999;
  const ids = Object.keys(ITEMS).filter((id) => ITEMS[id].cat !== 'cash' && ITEMS[id].cat !== 'task');
  p.stash = Array(ids.length * 2 + 60).fill(null);
  for (const id of ids) { const it = ITEMS[id], many = it.stack ?? 1; stashAdd(p, mk(id, many)); if (!it.stack || it.cat === 'ammo') stashAdd(p, mk(id, many)); }
  for (const id of Object.keys(ITEMS).filter((x) => ITEMS[x].cat === 'task')) stashAdd(p, mk(id, ITEMS[id].stack ?? 3));
  p.stashLevel = STASH_LEVELS.length - 1;
}
/** Turn test mode on (your real profile is put aside untouched) or off (it comes back exactly as it was). */
export function setTest(p: Profile, on: boolean): Profile {
  if (on && !p.test) {
    try { localStorage.setItem(BACKUP, JSON.stringify(p)); } catch { /* blocked storage */ }
    const t = newProfile(); t.test = true; fillTest(t); return t;
  }
  if (!on && p.test) {
    try { const s = localStorage.getItem(BACKUP); if (s) { localStorage.removeItem(BACKUP); return migrate(JSON.parse(s)); } } catch { /* fall through */ }
    return newProfile();
  }
  return p;
}

// --------------------------------------------------------------------- saving
const KEY = 'ironline.profile.v1';
export function load(): Profile { try { const s = localStorage.getItem(KEY); if (s) return migrate(JSON.parse(s)); } catch { /* fall through */ } return newProfile(); }
export function save(p: Profile) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage full or blocked */ } }
export const exportSave = (p: Profile) => JSON.stringify({ game: 'IRONLINE', saved: new Date().toISOString(), profile: p });
export function importSave(text: string): Profile { const o = JSON.parse(text); if (o.game !== 'IRONLINE' || !o.profile) throw new Error('Not an IRONLINE save'); return migrate(o.profile); }
function migrate(p: Profile): Profile {
  // drop anything the catalog no longer knows
  const ok = (s: Stack | null) => (s && ITEMS[s.id] ? s : null);
  p.stash = p.stash.map(ok); fitBoxes(p.kit);
  for (const b of ['pockets', 'rig', 'pack', 'secure'] as const) p.kit[b] = p.kit[b].map(ok);
  return p;
}

// --------------------------------------------------------------------- raid outcome
export interface RaidOutcome { outcome: 'extracted' | 'kia' | 'mia' | 'quit'; extract?: string; kills: number; place: string; time: number; killedBy?: string }
export interface Settlement { payout: number; cashIn: number; lost: Stack[]; foundValue: number; insuredLost: Stack[]; tasksDone: string[]; notes: string[] }

/**
 * Settle a raid: what you keep, lose, get paid. `start` is a snapshot of the kit you deployed with;
 * `end` is what you had at the end. Items found in the raid are marked `found`.
 */
export function settle(p: Profile, start: Kit, end: Kit, r: RaidOutcome, risk: Risk): Settlement {
  const R = RISK[risk], st: Settlement = { payout: 0, cashIn: 0, lost: [], foundValue: 0, insuredLost: [], tasksDone: [], notes: [] };
  p.raids++; p.stats.raids++; p.stats.kills += r.kills;
  const all = (k: Kit) => [...Object.values(k.equip).filter(Boolean) as Stack[], ...stacks(k)];
  st.foundValue = all(end).filter((s) => s.found).reduce((t, s) => t + value(s), 0);
  const survived = r.outcome === 'extracted';
  if (survived) {
    p.stats.extracts++;
    st.payout = Math.round((800 + r.kills * 250) * R.mult + R.bonus);
    p.kit = end;
  } else {
    p.stats.deaths++;
    if (R.keepKit) { st.lost = all(end).filter((s) => s.found); p.kit = clone(start); st.notes.push('SAFE: your kit came back with you.'); }
    else {
      st.lost = all(end).filter((s) => !(R.secure && end.secure.some((x) => x?.uid === s.uid)));
      const keep = emptyKit(); if (R.secure) keep.secure = end.secure; p.kit = keep;
      if (R.insurance) {
        const lostIds = new Set(st.lost.map((s) => s.uid));
        for (const s of all(start)) if (s.ins && lostIds.has(s.uid)) {
          p.insured.push({ s: { ...s, ins: undefined, found: false }, back: p.raids + (s.ins === 'premium' ? 1 : 2), lossChance: s.ins === 'premium' ? 0 : 0.1 });
          st.insuredLost.push(s);
        }
      }
      // lost every gun you own (none in the stash, none coming back from insurance)? the quartermaster issues a free starter kit
      if (!p.stash.some(isGun) && !p.insured.some((x) => isGun(x.s))) {
        const sk = starterKit(); sk.secure = keep.secure; p.kit = sk;
        st.notes.push('You lost everything. The quartermaster issued a starter kit: worn HX-4, P19, light rig, ammo and basic meds.');
      }
    }
  }
  if (p.test && !survived) { const k = clone(start); p.kit = k; st.notes.push('TEST MODE: your kit came back. Nothing is ever lost in test mode.'); }
  // cash you carried out goes into the bank
  for (const b of ['pockets', 'rig', 'pack', 'secure'] as const) p.kit[b] = p.kit[b].map((s) => { if (s?.id === 'cash') { st.cashIn += s.n; return null; } return s; });
  for (const s of [...p.kit.pockets, ...p.kit.rig, ...p.kit.pack, ...p.kit.secure, ...Object.values(p.kit.equip)]) if (s) delete s.found;
  p.bank += st.payout + st.cashIn;
  // tasks that count kills / extracts
  for (const t of TASKS) {
    const ts = p.tasks[t.id]; if (!ts || ts.state !== 'active') continue;
    if (t.kind === 'kill') ts.progress = Math.min(t.n, ts.progress + r.kills);
    if (t.kind === 'extract' && survived && (!t.at || t.at === r.extract)) ts.progress = Math.min(t.n, ts.progress + 1);
  }
  return st;
}

/** Insurance that comes back after this many raids. Call at the Hub after each raid. */
export function collectInsurance(p: Profile, rand: () => number): string[] {
  const msgs: string[] = [];
  p.insured = p.insured.filter((x) => {
    if (p.raids < x.back) return true;
    if (rand() < x.lossChance) { msgs.push(`Insurance: your ${item(x.s.id).name} was not recovered.`); return false; }
    const left = stashAdd(p, x.s); msgs.push(left ? `Insurance: no room in the stash for your ${item(x.s.id).name}; it waits in the mail.` : `Insurance returned your ${item(x.s.id).name}.`);
    return !!left;
  });
  return msgs;
}
export const insureCost = (s: Stack, kind: 'premium' | 'cheap') => Math.round(value(s) * (kind === 'premium' ? 0.15 : 0.07));

/** Hand in a task (fetch tasks take the items from the stash). */
export function turnIn(p: Profile, id: string): string | null {
  const t = TASKS.find((x) => x.id === id)!, ts = p.tasks[id];
  if (!ts || ts.state !== 'active') return 'Not active';
  if (t.kind === 'fetch') { if (stashCount(p, t.item!) < t.n) return `Need ${t.n} × ${item(t.item!).name} in the stash`; stashTake(p, t.item!, t.n); }
  else if (ts.progress < t.n) return `${ts.progress} / ${t.n}`;
  ts.state = 'done'; p.bank += t.reward.cash; p.rep[t.by] += t.reward.rep;
  if (t.reward.item) stashAdd(p, mk(t.reward.item[0], t.reward.item[1]));
  for (const n of TASKS) if (n.needs === id && !p.tasks[n.id]) p.tasks[n.id] = { state: 'active', progress: 0 };
  return null;
}
