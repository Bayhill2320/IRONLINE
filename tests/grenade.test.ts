import { describe, expect, it } from 'vitest';
import { fragDamage, shielding, smokeBlocks, stepNade, throwNade } from '../src/sim/grenade';
import { Solid } from '../src/sim/ballistics';

describe('grenades', () => {
  it('an overhand throw lands roughly where you aimed', () => {
    const n = throwNade('frag', 0, 0, 15, 0, 'p');
    for (let t = 0; t < 3.5; t += 0.02) stepNade(n, [], 0.02);
    expect(n.x).toBeGreaterThan(12); expect(n.x).toBeLessThan(19); expect(Math.abs(n.y)).toBeLessThan(0.5);
  });
  it('bounces off a wall instead of passing through', () => {
    const wall: Solid[] = [{ r: [5, -5, 5.3, 5], m: 'brick' }];
    const n = throwNade('frag', 0, 0, 15, 0, 'p');
    for (let t = 0; t < 3.5; t += 0.02) stepNade(n, wall, 0.02);
    expect(n.x).toBeLessThan(5);
  });
  it('brick shields you from a frag, wood only partly', () => {
    expect(shielding([{ r: [2, -1, 2.3, 1], m: 'brick' }], [0, 0], [4, 0])).toBe(0);
    expect(shielding([{ r: [2, -1, 2.3, 1], m: 'wood' }], [0, 0], [4, 0])).toBeCloseTo(0.5);
    expect(fragDamage(1)).toBeGreaterThan(100); expect(fragDamage(10)).toBe(0);
  });
  it('a grown smoke cloud blocks sight through it', () => {
    expect(smokeBlocks([{ x: 5, y: 0, r: 0, age: 10 }], [0, 0], [10, 0])).toBe(true);
    expect(smokeBlocks([{ x: 5, y: 8, r: 0, age: 10 }], [0, 0], [10, 0])).toBe(false);
  });
});
