// Bullets: trace a shot through the world, losing energy through soft materials and stopping on hard ones.
import { Rect, rayCircle, rayRect } from './geom';

export type Material = 'brick' | 'wood' | 'glass' | 'car' | 'low' | 'door' | 'foliage';
export interface Solid { r: Rect; m: Material; id?: string | number; }
export interface Target { id: string; x: number; y: number; r: number; lowCover?: boolean; }

/** How much energy a round keeps passing through each material (0 = stops it). Multiplied by the round's penetration skill. */
export const MATERIAL = {
  brick: { pass: 0, sight: true },
  wood: { pass: 0.6, sight: true },
  door: { pass: 0.7, sight: true },
  glass: { pass: 0.92, sight: false },
  car: { pass: 0.45, sight: true },
  low: { pass: 1, sight: false },
  foliage: { pass: 0.95, sight: true },     // hedges and windbreaks: hide you, barely slow a bullet
} as const;

export interface TraceEvent { t: number; x: number; y: number; m: Material; id?: string | number; through: boolean; }
export interface TraceResult { end: number; events: TraceEvent[]; hit?: { target: Target; t: number; energy: number }; }

/**
 * Follow one round from (ox, oy) along angle a.
 * pen: the round's penetration (0..1). 9 mm ~0.35, 5.56 ~0.6, 7.62×51 ~0.85, buckshot ~0.2.
 * Low cover (booths, counters) only stops rounds aimed at a target crouched or prone right behind it.
 */
export function traceShot(solids: Solid[], targets: Target[], ox: number, oy: number, a: number, maxDist: number, pen: number): TraceResult {
  const dx = Math.cos(a), dy = Math.sin(a);
  const hits: { t0: number; s: Solid }[] = [];
  for (const s of solids) { const h = rayRect(ox, oy, dx, dy, s.r); if (h && h[0] <= maxDist && h[1] > 0.02) hits.push({ t0: h[0], s }); }
  hits.sort((p, q) => p.t0 - q.t0);
  let tBest = Infinity, tgt: Target | undefined;
  for (const tg of targets) { const t = rayCircle(ox, oy, dx, dy, tg.x, tg.y, tg.r); if (t !== null && t > 0.05 && t < tBest && t <= maxDist) { tBest = t; tgt = tg; } }
  let energy = 1; const events: TraceEvent[] = [];
  for (const { t0, s } of hits) {
    if (tgt && t0 > tBest) break;
    let pass: number = MATERIAL[s.m].pass;
    if (s.m === 'low') {
      // only matters when someone is tucked down right behind it
      if (tgt?.lowCover && tBest - t0 < 1.6 && tBest > t0) pass = 0.35 * pen; else continue;
    } else if (pass < 1) pass = Math.min(1, pass * (0.4 + pen));
    if (s.m === 'brick') pass = 0;
    energy *= pass;
    const through = energy > 0.12;
    events.push({ t: t0, x: ox + dx * t0, y: oy + dy * t0, m: s.m, id: s.id, through });
    if (!through) return { end: t0, events };
  }
  if (tgt) return { end: tBest, events, hit: { target: tgt, t: tBest, energy } };
  return { end: maxDist, events };
}

/** Cheap line-of-sight test: is anything opaque between two points? */
export function clearSight(solids: Solid[], x0: number, y0: number, x1: number, y1: number): boolean {
  const d = Math.hypot(x1 - x0, y1 - y0); if (d < 1e-6) return true;
  const dx = (x1 - x0) / d, dy = (y1 - y0) / d;
  for (const s of solids) {
    if (!MATERIAL[s.m].sight) continue;
    const h = rayRect(x0, y0, dx, dy, s.r);
    if (h && h[0] < d - 0.05 && h[1] > 0.02) return false;
  }
  return true;
}
