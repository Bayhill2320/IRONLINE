// Grenades: flight with height, wall bounces, rolling, and what each kind does. Pure and testable.
import { Pt, rayRect } from './geom';
import { Solid } from './ballistics';

export type NadeKind = 'frag' | 'smoke' | 'flash';
export const NADE = {
  frag: { name: 'Frag', fuse: 3.5, lethal: 3.5, radius: 9, damage: 130 },
  smoke: { name: 'Smoke', fuse: 2.0, radius: 4.8, life: 40 },
  flash: { name: 'Flashbang', fuse: 2.2, radius: 13 },
} as const;
const G = 9.8;

export interface Nade { id: number; kind: NadeKind; x: number; y: number; z: number; vx: number; vy: number; vz: number; fuse: number; by: string; bounced: number }
export interface Smoke { x: number; y: number; r: number; age: number }

let nid = 1;
/** Throw from (x, y) toward (tx, ty). An overhand throw lands near the target; `underhand` is a short, low toss. */
export function throwNade(kind: NadeKind, x: number, y: number, tx: number, ty: number, by: string, underhand = false): Nade {
  const d = Math.min(Math.hypot(tx - x, ty - y), underhand ? 7 : 26), a = Math.atan2(ty - y, tx - x);
  const z0 = underhand ? 0.6 : 1.7, vz = underhand ? 2.2 : 4.6, t = (vz + Math.sqrt(vz * vz + 2 * G * z0)) / G;
  const v = d / t * 0.78;                                              // lands a bit short and rolls the rest
  return { id: nid++, kind, x: x + Math.cos(a) * 0.4, y: y + Math.sin(a) * 0.4, z: z0, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz, fuse: NADE[kind].fuse, by, bounced: 0 };
}

/** Advance a grenade. Returns true on the frame it goes off. */
export function stepNade(n: Nade, solids: Solid[], dt: number): boolean {
  const sub = 4, h = dt / sub;
  for (let i = 0; i < sub; i++) {
    const nx = n.x + n.vx * h, ny = n.y + n.vy * h;
    for (const s of solids) {
      if (s.m === 'low' && n.z > 0.9) continue;                       // flies over furniture and low fences
      if (s.m === 'glass') continue;                                  // goes through glass (the scene breaks it)
      const [x0, y0, x1, y1] = s.r;
      if (nx > x0 - 0.05 && nx < x1 + 0.05 && ny > y0 - 0.05 && ny < y1 + 0.05) {
        const inX = n.x > x0 - 0.05 && n.x < x1 + 0.05, inY = n.y > y0 - 0.05 && n.y < y1 + 0.05;
        if (!inX) n.vx = -n.vx * 0.4; if (!inY) n.vy = -n.vy * 0.4; if (inX && inY) { n.vx = -n.vx * 0.4; n.vy = -n.vy * 0.4; }
        n.bounced++; break;
      }
    }
    n.x += n.vx * h; n.y += n.vy * h;
    n.vz -= G * h; n.z += n.vz * h;
    if (n.z <= 0) { n.z = 0; if (n.vz < -1) { n.vz = -n.vz * 0.3; n.vx *= 0.6; n.vy *= 0.6; n.bounced++; } else { n.vz = 0; const f = Math.max(0, 1 - 3.2 * h); n.vx *= f; n.vy *= f; } }
  }
  n.fuse -= dt;
  return n.fuse <= 0;
}

/** How much of a blast reaches a point: brick and cars stop it, wood and doors halve it. */
export function shielding(solids: Solid[], from: Pt, to: Pt): number {
  const dx = to[0] - from[0], dy = to[1] - from[1], d = Math.hypot(dx, dy); if (d < 0.05) return 1;
  let k = 1;
  for (const s of solids) {
    if (s.m === 'glass') continue;
    const hit = rayRect(from[0], from[1], dx / d, dy / d, s.r);
    if (!hit || hit[0] > d || hit[1] < 0) continue;
    if (s.m === 'brick' || s.m === 'car') return 0;
    k *= s.m === 'low' ? 0.75 : 0.5;
  }
  return k;
}
/** Frag damage at distance d (before shielding). */
export const fragDamage = (d: number) => (d >= NADE.frag.radius ? 0 : d < 1 ? NADE.frag.damage : NADE.frag.damage * Math.pow(1 - (d - 1) / (NADE.frag.radius - 1), 1.6));

/** Does a smoke cloud block the line from a to b? */
export function smokeBlocks(smokes: Smoke[], a: Pt, b: Pt): boolean {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
  for (const s of smokes) {
    const r = smokeRadius(s); if (r < 0.5) continue;
    const t = Math.max(0, Math.min(L, ((s.x - a[0]) * dx + (s.y - a[1]) * dy) / L));
    const px = a[0] + dx / L * t, py = a[1] + dy / L * t;
    if (Math.hypot(px - s.x, py - s.y) < r * 0.85) return true;
  }
  return false;
}
/** Cloud size over its life: blooms over 3 s, thins out over the last 8 s. */
export const smokeRadius = (s: Smoke) => NADE.smoke.radius * Math.min(1, s.age / 3) * (s.age > NADE.smoke.life - 8 ? Math.max(0, (NADE.smoke.life - s.age) / 8) : 1);
/** Distance along a ray to where smoke makes it opaque (∞ if none). */
export function smokeRange(smokes: Smoke[], ox: number, oy: number, a: number): number {
  const ux = Math.cos(a), uy = Math.sin(a); let best = Infinity;
  for (const s of smokes) {
    const r = smokeRadius(s) * 0.85; if (r < 0.5) continue;
    const fx = ox - s.x, fy = oy - s.y, b = fx * ux + fy * uy, c = fx * fx + fy * fy - r * r, disc = b * b - c;
    if (c < 0) { best = Math.min(best, 1.2); continue; }                  // you're inside it
    if (disc < 0) continue;
    const t = -b - Math.sqrt(disc); if (t > 0) best = Math.min(best, t + 1.0);
  }
  return best;
}
