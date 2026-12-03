import { describe, expect, it } from 'vitest';
import { apply, cantUse, damage, newBody, tick, ZONE_HP } from '../src/sim/medical';

const never = () => 0.99, always = () => 0.0;

describe('body', () => {
  it('a blacked-out limb passes damage on to the chest', () => {
    const b = newBody(); damage(b, 'larm', 80, never);
    expect(b.hp.larm).toBe(0);
    expect(b.hp.thorax).toBeLessThan(ZONE_HP.thorax);
    expect(b.dead).toBe(false);
  });
  it('head or chest at zero is death', () => {
    const b = newBody(); damage(b, 'head', 40, never); expect(b.dead).toBe(true);
  });
  it('bleeds drain over time; a heavy bleed kills if left alone', () => {
    const b = newBody(); damage(b, 'thorax', 40, always);
    expect(b.bleeds[0].heavy).toBe(true);
    for (let t = 0; t < 60 && !b.dead; t += 0.5) tick(b, 0.5);
    expect(b.dead).toBe(true);
  });
  it('meds: bandage light, tourniquet heavy, splint fractures, surgical restores a limb', () => {
    const b = newBody();
    b.bleeds.push({ zone: 'larm', heavy: false }, { zone: 'thorax', heavy: true }); b.fractures.push('lleg'); b.hp.rarm = 0;
    expect(cantUse(b, 'bandage')).toBeNull(); apply(b, 'bandage'); expect(b.bleeds.some((x) => !x.heavy)).toBe(false);
    apply(b, 'tourniquet'); expect(b.bleeds.length).toBe(0);
    expect(cantUse(b, 'tourniquet')).not.toBeNull();
    apply(b, 'splint'); expect(b.fractures.length).toBe(0);
    apply(b, 'surgical'); expect(b.hp.rarm).toBeGreaterThan(0);
  });
});
