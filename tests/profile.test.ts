import { beforeEach, describe, expect, it } from 'vitest';
import { add, clone, count, emptyKit, equip, mk, take, weight } from '../src/sim/inventory';
import { newProfile, settle, stashAdd, turnIn, collectInsurance, exportSave, importSave } from '../src/sim/profile';
import { buy, rollLoot, sell, stock } from '../src/sim/economy';

describe('inventory', () => {
  it('stacks merge and split at the stack limit, and a rig adds slots', () => {
    const k = emptyKit();
    expect(add(k, mk('a556', 200))).toBeNull();          // 120 + 80 in two pocket slots
    expect(count(k, 'a556')).toBe(200);
    equip(k, 'rig', mk('rig_light')); expect(k.rig.length).toBe(6);
    expect(take(k, 'a556', 150)).toBe(150); expect(count(k, 'a556')).toBe(50);
  });
  it('swapping to a smaller rig spills what no longer fits', () => {
    const k = emptyKit(); equip(k, 'rig', mk('rig_assault'));
    for (let i = 0; i < 10; i++) k.rig[i] = mk('v_phone');
    const out = equip(k, 'rig', mk('rig_light'));
    expect(k.rig.length).toBe(6); expect(out.some((s) => s.id === 'rig_assault')).toBe(true);
  });
  it('weight counts equipped gear and contents', () => {
    const k = emptyKit(); equip(k, 'armor', mk('ar_heavy')); add(k, mk('a556', 100));
    expect(weight(k)).toBeCloseTo(12.2, 1);
  });
});

describe('profile and raids', () => {
  let rnd: () => number;
  beforeEach(() => { rnd = () => 0.99; });
  it('a new profile has the lean starter kit and active first tasks', () => {
    const p = newProfile();
    expect(p.kit.equip.primary?.id).toBe('hx4_worn'); expect(p.bank).toBeGreaterThan(0);
    expect(p.tasks.doyle1.state).toBe('active'); expect(p.tasks.doyle2).toBeUndefined();
  });
  it('extracting keeps loot, banks cash and pays the risk multiplier', () => {
    const p = newProfile(), start = clone(p.kit), end = clone(p.kit);
    add(end, mk('v_ring', 1, { found: true })); add(end, mk('cash', 300, { found: true }));
    const s = settle(p, start, end, { outcome: 'extracted', kills: 2, place: 'x', time: 1 }, 'allin');
    expect(s.payout).toBe(Math.round((800 + 500) * 2 + 2500)); expect(s.cashIn).toBe(300);
    expect(count(p.kit, 'v_ring')).toBe(1);
  });
  it('dying on SAFE keeps the kit but loses found loot; STANDARD loses it but keeps the secure pouch', () => {
    const p = newProfile(), start = clone(p.kit), end = clone(p.kit); add(end, mk('v_ring', 1, { found: true }));
    settle(p, start, end, { outcome: 'kia', kills: 0, place: 'x', time: 1 }, 'safe');
    expect(p.kit.equip.primary?.id).toBe('hx4_worn'); expect(count(p.kit, 'v_ring')).toBe(0);
    const q = newProfile(); q.kit.secure[0] = mk('v_watch'); q.kit.equip.primary!.ins = 'premium';
    const st2 = clone(q.kit);
    settle(q, st2, clone(q.kit), { outcome: 'kia', kills: 0, place: 'x', time: 1 }, 'standard');
    expect(q.kit.equip.primary).toBeUndefined(); expect(q.kit.secure[0]?.id).toBe('v_watch');
    expect(q.insured.length).toBe(1);
    q.raids++; expect(collectInsurance(q, rnd).length).toBe(1);
    expect(q.stash.some((s) => s?.id === 'hx4_worn')).toBe(true);
  });
  it('ALL IN loses the secure pouch too', () => {
    const p = newProfile(); p.kit.secure[0] = mk('v_watch');
    settle(p, clone(p.kit), clone(p.kit), { outcome: 'kia', kills: 0, place: 'x', time: 1 }, 'allin');
    expect(p.kit.secure[0]).toBeFalsy();
  });
  it('tasks: kills count from raids, fetch takes items from the stash, next task unlocks', () => {
    const p = newProfile();
    settle(p, clone(p.kit), clone(p.kit), { outcome: 'extracted', kills: 3, place: 'x', time: 1 }, 'standard');
    expect(turnIn(p, 'doyle1')).toBeNull(); expect(p.tasks.doyle2.state).toBe('active');
    expect(turnIn(p, 'mae1')).not.toBeNull();
    for (let i = 0; i < 3; i++) stashAdd(p, mk('t_meds'));
    expect(turnIn(p, 'mae1')).toBeNull(); expect(p.rep.mae).toBeGreaterThan(0);
  });
  it('traders: tier locks, buying costs money, selling pays', () => {
    const p = newProfile(), st = stock(p, 'doyle');
    expect(st.find((o) => o.d.id === 'warden')!.locked).toBe(true);
    const sv = st.find((o) => o.d.id === 'sv47')!, before = p.bank;
    p.bank = 10000; expect(buy(p, sv)).toBeNull(); expect(p.bank).toBe(10000 - sv.price);
    const i = p.stash.findIndex((s) => s?.id === 'sv47'); const got = sell(p, i, 'doyle');
    expect(got).toBeGreaterThan(0); expect(got).toBeLessThan(sv.price); void before;
  });
  it('loot rolls are repeatable for a seed and marked as found', () => {
    const a = rollLoot('register', 42), b = rollLoot('register', 42);
    expect(a.map((s) => s.id)).toEqual(b.map((s) => s.id)); expect(a.every((s) => s.found)).toBe(true);
  });
  it('saves round-trip through export/import', () => {
    const p = newProfile(); p.bank = 1234;
    expect(importSave(exportSave(p)).bank).toBe(1234);
  });
});

import { describe as d2, it as i2, expect as e2 } from 'vitest';
import { newProfile as np2, settle as st2 } from '../src/sim/profile';
import { clone as cl2 } from '../src/sim/inventory';
d2('starter kit', () => {
  i2('losing every gun on an ALL IN death issues a starter kit', () => {
    const p = np2(); p.stash = p.stash.map(() => null); const start = cl2(p.kit);
    const s = st2(p, start, cl2(p.kit), { outcome: 'kia', kills: 0, place: 'x', time: 1 }, 'allin');
    e2(p.kit.equip.primary?.id).toBe('hx4_worn'); e2(s.notes.join(' ')).toMatch(/starter kit/);
  });
  i2('no starter kit while a gun waits in the stash', () => {
    const p = np2(); p.stash[5] = { id: 'p19', n: 1, uid: 'x1' } as never; const start = cl2(p.kit);
    st2(p, start, cl2(p.kit), { outcome: 'kia', kills: 0, place: 'x', time: 1 }, 'allin');
    e2(p.kit.equip.primary).toBeUndefined();
  });
});
