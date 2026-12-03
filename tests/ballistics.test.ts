import { describe, expect, it } from 'vitest';
import { clearSight, Solid, traceShot } from '../src/sim/ballistics';
import { visibility } from '../src/sim/vision';

const wall = (m: Solid['m']): Solid => ({ r: [5, -1, 5.2, 1], m });
const target = { id: 'e', x: 10, y: 0, r: 0.3 };

describe('traceShot', () => {
  it('brick stops every round', () => {
    const r = traceShot([wall('brick')], [target], 0, 0, 0, 50, 0.9);
    expect(r.hit).toBeUndefined(); expect(r.end).toBeCloseTo(5);
  });
  it('a rifle round goes through a wooden wall with less energy, a pistol round loses more', () => {
    const rifle = traceShot([wall('wood')], [target], 0, 0, 0, 50, 0.88), pistol = traceShot([wall('wood')], [target], 0, 0, 0, 50, 0.28);
    expect(rifle.hit).toBeDefined(); expect(rifle.hit!.energy).toBeLessThan(1);
    expect(pistol.hit?.energy ?? 0).toBeLessThan(rifle.hit!.energy);
  });
  it('glass barely slows a round and is reported so it can break', () => {
    const r = traceShot([wall('glass')], [target], 0, 0, 0, 50, 0.6);
    expect(r.hit!.energy).toBeGreaterThan(0.8); expect(r.events[0].m).toBe('glass');
  });
  it('low cover only protects someone crouched right behind it', () => {
    const low: Solid = { r: [9, -1, 9.3, 1], m: 'low' };
    expect(traceShot([low], [target], 0, 0, 0, 50, 0.6).hit!.energy).toBe(1);
    expect(traceShot([low], [{ ...target, lowCover: true }], 0, 0, 0, 50, 0.6).hit?.energy ?? 0).toBeLessThan(0.5);
  });
});

describe('sight', () => {
  it('you can see through glass but not wood', () => {
    expect(clearSight([wall('glass')], 0, 0, 10, 0)).toBe(true);
    expect(clearSight([wall('wood')], 0, 0, 10, 0)).toBe(false);
  });
  it('the vision cone stops at walls', () => {
    const poly = visibility([{ r: [5, -5, 5.2, 5], m: 'brick' }], 0, 0, 0, 0.3, () => 30, 10);
    expect(Math.max(...poly.map((p) => p[0]))).toBeLessThan(5.1);
  });
});
