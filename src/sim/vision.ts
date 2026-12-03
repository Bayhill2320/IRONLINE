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

/** Time of day and weather: how far you see, how the world is coloured, how dark it is outside your view. */
export type Light = 'day' | 'dusk' | 'night';
export type Weather = 'overcast' | 'clear' | 'rain' | 'fog';
export interface Conditions {
  label: string;
  range: number;        // how far you can make things out (m)
  fade: number;         // fraction of range where the view starts fading out
  inside: number;       // light inside your view (0..1 per channel, as 0xRRGGBB): multiplies the scene
  outside: number;      // light outside your view
  torch: number;        // flashlight colour added on top (0 = no use)
  grade: number[];      // 4x5 colour matrix for the whole picture (offsets 0..255)
  enemySpot: number;    // how fast enemies notice you
  hearing: number;      // how far enemies hear footsteps (rain masks them)
  rain: boolean;
}
const ID = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];
/** (a*keep + lum*(1-keep)) * tint + offset, like the concept-board grades. */
function grade(keep: number, tint: [number, number, number], off: [number, number, number] = [0, 0, 0]): number[] {
  const m: number[] = [], l = (1 - keep) / 3;
  for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) m.push(tint[r] * ((r === c ? keep : 0) + l)); m.push(0, off[r] * 255); }
  return m.concat([0, 0, 0, 1, 0]);
}
const mix = (a: number, b: number, t: number) => {
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
};

export function conditions(light: Light, weather: Weather): Conditions {
  const base: Record<Light, Conditions> = {
    day: { label: 'DAY', range: 60, fade: 0.7, inside: 0xffffff, outside: 0x6e7278, torch: 0, grade: grade(0.88, [1, 1, 0.98]), enemySpot: 1, hearing: 1, rain: false },
    dusk: { label: 'DUSK', range: 30, fade: 0.55, inside: 0xfff4e6, outside: 0x4a423c, torch: 0x6a5a40, grade: grade(0.72, [1.08, 0.88, 0.7], [0.05, 0.018, 0]), enemySpot: 0.8, hearing: 1, rain: false },
    night: { label: 'NIGHT', range: 7, fade: 0.25, inside: 0x2a3246, outside: 0x07090e, torch: 0xf4e8d2, grade: grade(0.55, [0.92, 0.98, 1.1]), enemySpot: 0.45, hearing: 1, rain: false },
  };
  const c = { ...base[light] };
  if (weather === 'clear') { c.grade = light === 'day' ? ID.slice() : c.grade; c.label += ' · CLEAR'; }
  if (weather === 'overcast') c.label += ' · OVERCAST';
  if (weather === 'rain') {
    c.label += ' · RAIN'; c.rain = true; c.range *= 0.75; c.hearing = 0.55; c.enemySpot *= 0.85;
    c.inside = mix(c.inside, 0x000000, 0.12); c.outside = mix(c.outside, 0x000000, 0.25);
    c.grade = grade(0.55, light === 'night' ? [0.82, 0.9, 1.08] : [0.84, 0.9, 0.98]);
  }
  if (weather === 'fog') {
    c.label += ' · FOG'; c.range = Math.min(c.range, light === 'night' ? 6 : 16); c.fade = 0.3; c.enemySpot *= 0.8;
    c.outside = mix(c.outside, 0x9a9ea2, light === 'night' ? 0.08 : 0.3);
    c.grade = grade(0.6, light === 'dusk' ? [1.02, 0.92, 0.82] : [0.94, 0.97, 1]);
  }
  return c;
}
export { mix as mixColour };
