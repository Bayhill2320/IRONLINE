// What the player can see: a ray-cast visibility polygon (cone + small awareness circle), blocked by opaque solids.
import { MATERIAL, Solid } from './ballistics';
import { Pt, rayRect } from './geom';

/** Polygon of visible area. range(angle) lets a flashlight cone reach further than the rest of the view at night. */
export function visibility(solids: Solid[], ox: number, oy: number, facing: number, halfAngle: number, range: (a: number) => number, rays = 160): Pt[] {
  const opaque = solids.filter((s) => MATERIAL[s.m].sight);
  const pts: Pt[] = [[ox, oy]];
  for (let i = 0; i <= rays; i++) {
    const a = facing - halfAngle + (2 * halfAngle * i) / rays, dx = Math.cos(a), dy = Math.sin(a);
    let d = range(a);
    for (const s of opaque) { const h = rayRect(ox, oy, dx, dy, s.r); if (h && h[0] < d && h[1] > 0.01) d = Math.max(0.05, h[0]); }
    pts.push([ox + dx * d, oy + dy * d]);
  }
  return pts;
}

/** Full circle (used for the "you can sense what's right next to you" bubble). */
export function circleVisibility(solids: Solid[], ox: number, oy: number, radius: number, rays = 48): Pt[] {
  return visibility(solids, ox, oy, 0, Math.PI, () => radius, rays).slice(1);
}

/** How the time of day changes your sight. */
export type Light = 'day' | 'dusk' | 'night';
export const LIGHT = {
  day: { label: 'DAY', range: 60, outside: 0.58, inside: 0, enemySpot: 1 },
  dusk: { label: 'DUSK', range: 32, outside: 0.72, inside: 0.2, enemySpot: 0.8 },
  night: { label: 'NIGHT', range: 7, outside: 0.9, inside: 0.5, enemySpot: 0.45 },
} as const;
