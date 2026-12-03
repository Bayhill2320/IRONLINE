import { describe, expect, it } from 'vitest';
import { Gun } from '../src/sim/weapon';
import { WEAPONS } from '../src/data/weapons';

const ctx = { ads: 0, speed: 0, running: false, stance: 'stand' as const, armHurt: false };
const rand = () => 0.5;

describe('Gun', () => {
  it('only guns with more than one mode can switch', () => {
    expect(new Gun(WEAPONS.hx4).cycleMode()).toBe(true);
    expect(new Gun(WEAPONS.warden).cycleMode()).toBe(false);
    expect(new Gun(WEAPONS.m12).cycleMode()).toBe(false);
  });
  it('fires one round per shot and clicks when empty', () => {
    const g = new Gun(WEAPONS.p19);
    for (let i = 0; i < 17; i++) { expect(g.fire(ctx, rand)).not.toBeNull(); g.update(1, false); }
    expect(g.loaded.rounds).toBe(0);
    expect(g.fire(ctx, rand)).toBeNull();
  });
  it('tactical reload takes the fullest spare and puts the partial mag back as an estimate', () => {
    const g = new Gun(WEAPONS.hx4);
    for (let i = 0; i < 10; i++) { g.fire(ctx, rand); g.update(1, false); }
    expect(g.reload()).toBe(true);
    g.update(WEAPONS.hx4.reload + 0.01, false);
    expect(g.loaded.rounds).toBe(30);
    expect(g.mags.some((m) => m.rounds === 20 && m.est)).toBe(true);
  });
  it('shotgun loads one shell at a time and firing interrupts it', () => {
    const g = new Gun(WEAPONS.m12);
    g.fire(ctx, rand); g.update(1, false); g.fire(ctx, rand); g.update(1, false);
    expect(g.loaded.rounds).toBe(4);
    g.reload(); g.update(0.56, false); expect(g.loaded.rounds).toBe(5);
    g.fire(ctx, rand); g.update(1, false); expect(g.loaded.rounds).toBe(4);
  });
  it('shotgun fires a spread of pellets', () => {
    expect(new Gun(WEAPONS.m12).fire(ctx, Math.random)!.length).toBe(9);
  });
  it('aiming down sights, crouching and standing still tighten the cone; running opens it', () => {
    const g = new Gun(WEAPONS.hx4);
    const hip = g.spread(ctx), ads = g.spread({ ...ctx, ads: 1 }), crouch = g.spread({ ...ctx, stance: 'crouch' }), run = g.spread({ ...ctx, speed: 4, running: true });
    expect(ads).toBeLessThan(hip); expect(crouch).toBeLessThan(hip); expect(run).toBeGreaterThan(hip);
  });
  it('bloom builds while firing and recovers after', () => {
    const g = new Gun(WEAPONS.sv47); g.cycleMode();
    for (let i = 0; i < 8; i++) { g.fire(ctx, rand); g.update(0.1, true); }
    const hot = g.spread(ctx);
    g.update(2, false);
    expect(g.spread(ctx)).toBeLessThan(hot);
  });
  it('the Warden is pinpoint aimed but worst from the hip', () => {
    const w = new Gun(WEAPONS.warden), s = new Gun(WEAPONS.mx9s);
    expect(w.spread({ ...ctx, ads: 1 })).toBeLessThan(s.spread({ ...ctx, ads: 1 }));
    expect(w.spread(ctx)).toBeGreaterThan(s.spread(ctx));
  });
  it('check mag gives an estimate', () => {
    const g = new Gun(WEAPONS.hx4);
    expect(g.check()).toBe('full');
    for (let i = 0; i < 16; i++) { g.fire(ctx, rand); g.update(1, false); }
    expect(g.check()).toBe('about half');
  });
});
