// 0.6.5 rules: the special weapon takes the melee slot, bolt-actions cycle, the stash sorts and merges, sidearms are sidearms.
import { describe, expect, it } from 'vitest';
import { emptyKit, equip, mk } from '../src/sim/inventory';
import { move } from '../src/sim/transfer';
import { Gun } from '../src/sim/weapon';
import { WEAPONS, isSidearm } from '../src/data/weapons';
import { newProfile, sortStash } from '../src/sim/profile';

describe('0.6.5 loadout', () => {
  it('a special weapon pushes the melee weapon out of its slot', () => {
    const k = emptyKit(); k.pack = [null, null, null];
    expect(equip(k, 'melee', mk('knife'))).toEqual([]);
    const out = equip(k, 'primary', mk('rk74'));
    expect(k.equip.melee).toBeUndefined();
    expect(out.map((s) => s.id)).toContain('knife');
    expect(equip(k, 'melee', mk('hatchet'))[0].id).toBe('hatchet');   // refused while the LMG is equipped
  });
  it('dragging the LMG onto the primary slot also frees the melee slot', () => {
    const k = emptyKit(); k.pockets = [mk('rk74'), null, null, null]; equip(k, 'melee', mk('knife'));
    k.pack = [null, null, null, null];
    expect(move(k, null, 'pockets:0', 'equip:primary')).toBeNull();
    expect(k.equip.primary?.id).toBe('rk74'); expect(k.equip.melee).toBeUndefined();
  });
  it('the revolver is a sidearm', () => { expect(isSidearm('r6')).toBe(true); expect(isSidearm('k98m')).toBe(false); });
});

describe('0.6.5 guns', () => {
  it('a bolt-action has to cycle between shots', () => {
    const g = new Gun(WEAPONS.k98m), c = { ads: 1, speed: 0, running: false, stance: 'stand' as const, armHurt: false };
    expect(g.fire(c, () => 0.5)!.length).toBe(1);
    g.cooldown = 0; expect(g.fire(c, () => 0.5)).toEqual([]);   // still working the bolt
    g.update(2, false); expect(g.fire(c, () => 0.5)!.length).toBe(1);
  });
  it('every gun has a muzzle velocity', () => { for (const w of Object.values(WEAPONS)) expect(w.vel).toBeGreaterThan(200); });
});

describe('0.6.5 stash', () => {
  it('sort merges partial stacks and puts guns first', () => {
    const p = newProfile(); p.stash = [mk('a556', 50), null, mk('v_cigs', 2), mk('a556', 40), mk('hx4'), null];
    sortStash(p);
    expect(p.stash[0]!.id).toBe('hx4');
    expect(p.stash.filter((s) => s?.id === 'a556').map((s) => s!.n)).toEqual([90]);
    expect(p.stash.length).toBe(6);
  });
});
