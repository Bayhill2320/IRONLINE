import { describe, expect, it } from 'vitest';
import { Nav } from '../src/sim/nav';
import { AI, covered, findCover, hear, makeAgent, makeSquad, think } from '../src/sim/ai';
import { Solid } from '../src/sim/ballistics';
import { Rect } from '../src/sim/geom';
import { makeRng } from '../src/core/rng';

// a 30 x 20 m yard with a wall across the middle that has a 1 m doorway at x 14..15
const walls: Rect[] = [[0, 9.9, 14, 10.1], [15, 9.9, 30, 10.1]];
const solids: Solid[] = walls.map((r) => ({ r, m: 'brick' }));

describe('nav', () => {
  const nav = new Nav(30, 20, walls, { passable: [[14, 9.6, 15, 10.4]] });
  it('routes through the doorway instead of through the wall', () => {
    const p = nav.path(5, 5, 5, 15)!;
    expect(p).not.toBeNull();
    expect(p.some(([x, y]) => x > 13 && x < 16 && Math.abs(y - 10) < 1.5)).toBe(true);
    for (let i = 1; i < p.length; i++) expect(nav.clear(p[i - 1][0], p[i - 1][1], p[i][0], p[i][1])).toBe(true);
  });
  it('knows walls are not walkable and finds the nearest free spot', () => {
    expect(nav.walkable(5, 10)).toBe(false);
    const n = nav.nearest(5, 10)!; expect(nav.walkable(n[0], n[1])).toBe(true);
  });
});

describe('cover', () => {
  const nav = new Nav(30, 20, walls, { passable: [[14, 9.6, 15, 10.4]] });
  it('a spot behind the wall is covered from a threat on the other side', () => {
    expect(covered(solids, [5, 15], [5, 8])).toBe(true);
    expect(covered(solids, [5, 15], [5, 12])).toBe(false);
  });
  it('finds cover behind the wall when shot at in the open', () => {
    const a = makeAgent('a', 'S', 'point', 20, 11.5, 0);
    const w = { nav, solids, time: 0, rand: makeRng(1) };
    const c = findCover(w, a, [20, 18])!;
    expect(c).not.toBeNull();
    expect(covered(solids, [20, 18], c)).toBe(true);
  });
});

describe('soldier behaviour', () => {
  const nav = new Nav(30, 20, walls, { passable: [[14, 9.6, 15, 10.4]] });
  const world = () => ({ nav, solids, time: 0, rand: makeRng(3) });
  it('needs time to spot you, then fights', () => {
    const a = makeAgent('a', 'S', 'point', 5, 5, 0), sq = makeSquad('S', [[5, 5], [10, 5]]), w = world();
    const s = { sees: true, px: 12, py: 5, gain: 1.2 };
    think(a, sq, [a], s, w, 0.1);
    expect(a.state).not.toBe('combat');                  // not instant
    for (let i = 0; i < 12; i++) { w.time += 0.1; think(a, sq, [a], s, w, 0.1); }
    expect(a.state).toBe('combat');
  });
  it('fires in bursts and reloads', () => {
    const a = makeAgent('a', 'S', 'point', 5, 5, 0), sq = makeSquad('S', [[5, 5]]), w = world();
    a.aware = 2; a.state = 'combat'; a.lastKnown = { x: 12, y: 5, t: 0 }; a.cover = null;
    let shots = 0;
    for (let i = 0; i < 400; i++) { w.time += 0.02; a.thinkT = 99; const it = think(a, sq, [a], { sees: true, px: 12, py: 5, gain: 2 }, w, 0.02); if (it.fire) shots++; a.facing = it.face ?? a.facing; }
    expect(shots).toBeGreaterThan(5);
    expect(shots).toBeLessThan(400 * 0.02 / AI.burstGap);   // not a hose: pauses between bursts
  });
  it('hearing a shot nearby puts them on alert and tells the squad over the radio', () => {
    const a = makeAgent('a', 'S', 'point', 5, 5, 0), b = makeAgent('b', 'S', 'flank', 7, 5, 0), sq = makeSquad('S', [[5, 5]]), w = world();
    hear(a, sq, 10, 15, 'shot', w);
    expect(a.state).toBe('combat');
    w.time += 1.2; think(b, sq, [a, b], { sees: false, px: 0, py: 0, gain: 0 }, w, 0.016);
    expect(b.state).toBe('combat');
  });
  it('the radio call reaches the squad even while the spotter keeps seeing you', () => {
    const a = makeAgent('a', 'S', 'point', 5, 5, 0), b = makeAgent('b', 'S', 'flank', 3, 5, 180), sq = makeSquad('S', [[5, 5]]), w = world();
    a.aware = 2;
    for (let i = 0; i < 30; i++) { w.time += 0.05; think(a, sq, [a, b], { sees: true, px: 12, py: 5, gain: 2 }, w, 0.05); think(b, sq, [a, b], { sees: false, px: 0, py: 0, gain: 0 }, w, 0.05); }
    expect(b.state).toBe('combat');
  });
  it('gives up and searches when you have gone', () => {
    const a = makeAgent('a', 'S', 'point', 5, 5, 0), sq = makeSquad('S', [[5, 5]]), w = world();
    a.state = 'combat'; a.aware = 1; a.lastKnown = { x: 6, y: 6, t: 0 };
    for (let i = 0; i < 600 && a.state === 'combat'; i++) { w.time += 0.05; const it = think(a, sq, [a], { sees: false, px: 0, py: 0, gain: 0 }, w, 0.05); if (it.move) { const d = Math.hypot(it.move[0] - a.x, it.move[1] - a.y); if (d > 0.01) { a.x += (it.move[0] - a.x) / d * Math.min(d, it.speed * 0.05); a.y += (it.move[1] - a.y) / d * Math.min(d, it.speed * 0.05); } } }
    expect(a.state).toBe('search');
  });
});

import { hostile } from '../src/game/factions';
import { hear as hear2, makeAgent as mkA, makeSquad as mkS } from '../src/sim/ai';
describe('factions and world reactions (0.6)', () => {
  it('Militia are wary of you until provoked; Drifters and Coalition are hostile; factions fight each other', () => {
    expect(hostile('militia', 'player')).toBe(false); expect(hostile('militia', 'player', true)).toBe(true);
    expect(hostile('drifter', 'player')).toBe(true); expect(hostile('coalition', 'player')).toBe(true);
    expect(hostile('militia', 'coalition')).toBe(true); expect(hostile('drifter', 'coalition')).toBe(true); expect(hostile('coalition', 'coalition')).toBe(false);
  });
  it('birds or a dog make a soldier look or wander over, never start a firefight', () => {
    const nav = { walkable: () => true, nearest: (x: number, y: number) => [x, y] as [number, number], path: (_a: number, _b: number, x: number, y: number) => [[x, y]] as [number, number][] };
    const w = { nav, solids: [], time: 0, rand: () => 0.1 };
    const a = mkA('a', 's', 'point', 0, 0, 0), sq = mkS('s', [[0, 0]]);
    hear2(a, sq, 20, 0, 'animal', w); expect(a.state).toBe('investigate'); expect(sq.alert).toBe(0); expect(sq.radio).toBeNull();
  });
});
