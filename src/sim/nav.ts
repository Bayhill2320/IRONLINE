// Walkable grid (0.5 m cells) and A* pathfinding for AI. Pure and testable.
import { Pt, Rect } from './geom';

export interface NavOpts { cell?: number; radius?: number; passable?: Rect[] }

export class Nav {
  readonly cell: number; readonly cols: number; readonly rows: number;
  private blocked: Uint8Array;

  /** `solids` block walking; `passable` (door gaps) are carved back out so AI can route through doors. */
  constructor(readonly w: number, readonly h: number, solids: Rect[], o: NavOpts = {}) {
    this.cell = o.cell ?? 0.5; const r = o.radius ?? 0.28;
    this.cols = Math.ceil(w / this.cell); this.rows = Math.ceil(h / this.cell);
    this.blocked = new Uint8Array(this.cols * this.rows);
    for (const [x0, y0, x1, y1] of solids) this.mark(x0 - r, y0 - r, x1 + r, y1 + r, 1);
    for (const [x0, y0, x1, y1] of o.passable ?? []) this.mark(x0, y0, x1, y1, 0);
  }
  private mark(x0: number, y0: number, x1: number, y1: number, v: number) {
    const c0 = Math.max(0, Math.floor(x0 / this.cell)), c1 = Math.min(this.cols - 1, Math.floor((x1 - 1e-6) / this.cell));
    const r0 = Math.max(0, Math.floor(y0 / this.cell)), r1 = Math.min(this.rows - 1, Math.floor((y1 - 1e-6) / this.cell));
    for (let rr = r0; rr <= r1; rr++) for (let cc = c0; cc <= c1; cc++) {
      // a cell counts as touching the rect if its centre is inside (keeps 1-cell gaps like doors open)
      const cx = (cc + 0.5) * this.cell, cy = (rr + 0.5) * this.cell;
      if (cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1) this.blocked[rr * this.cols + cc] = v;
    }
  }
  /** Block a cell by its index (used for deep water from the ground map). */
  block(c: number, r: number) { if (c >= 0 && r >= 0 && c < this.cols && r < this.rows) this.blocked[r * this.cols + c] = 1; }
  walkable(x: number, y: number) {
    const c = Math.floor(x / this.cell), r = Math.floor(y / this.cell);
    return c >= 0 && r >= 0 && c < this.cols && r < this.rows && !this.blocked[r * this.cols + c];
  }
  /** Nearest walkable cell centre to (x, y), searching outward. */
  nearest(x: number, y: number, maxR = 6): Pt | null {
    if (this.walkable(x, y)) return [x, y];
    const c0 = Math.floor(x / this.cell), r0 = Math.floor(y / this.cell);
    for (let d = 1; d <= maxR / this.cell; d++)
      for (let dr = -d; dr <= d; dr++) for (let dc = -d; dc <= d; dc++) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== d) continue;
        const c = c0 + dc, r = r0 + dr;
        if (c >= 0 && r >= 0 && c < this.cols && r < this.rows && !this.blocked[r * this.cols + c]) return [(c + 0.5) * this.cell, (r + 0.5) * this.cell];
      }
    return null;
  }
  /** Straight walk possible from a to b (samples the grid every quarter cell). */
  clear(ax: number, ay: number, bx: number, by: number) {
    // a body-wide strip, not a thin line, so smoothed routes don't graze wall corners a person can't fit past
    const d = Math.hypot(bx - ax, by - ay), n = Math.ceil(d / (this.cell * 0.25)); if (d < 1e-6) return true;
    const px = -(by - ay) / d * 0.2, py = (bx - ax) / d * 0.2;
    for (let i = 1; i <= n; i++) {
      const t = i / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
      if (!this.walkable(x, y) || !this.walkable(x + px, y + py) || !this.walkable(x - px, y - py)) return false;
    }
    return true;
  }
  /** A* path (smoothed) from a to b, or null. `maxNodes` caps the work for one call. */
  path(ax: number, ay: number, bx: number, by: number, maxNodes = 20000): Pt[] | null {
    const s = this.nearest(ax, ay), g = this.nearest(bx, by); if (!s || !g) return null;
    const C = this.cols, cs = this.cell;
    const si = Math.floor(s[1] / cs) * C + Math.floor(s[0] / cs), gi = Math.floor(g[1] / cs) * C + Math.floor(g[0] / cs);
    if (si === gi) return [g];
    // sparse bookkeeping: the map is 6.6 million cells, a search touches a few thousand
    const G = new Map<number, number>(), F = new Map<number, number>(), closed = new Set<number>();
    const gs = { get: (i: number) => G.get(i) ?? Infinity }, from = { get: (i: number) => F.get(i) ?? -1 };
    const heap = new Heap(); G.set(si, 0); heap.push(si, 0);
    const gx = gi % C, gy = Math.floor(gi / C);
    const hfn = (i: number) => { const dx = Math.abs(i % C - gx), dy = Math.abs(Math.floor(i / C) - gy); return (dx + dy) + (Math.SQRT2 - 2) * Math.min(dx, dy); };
    let n = 0;
    while (heap.size && n++ < maxNodes) {
      const cur = heap.pop();
      if (cur === gi) break;
      if (closed.has(cur)) continue; closed.add(cur);
      const cx = cur % C, cy = Math.floor(cur / C);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= C || ny >= this.rows) continue;
        const ni = ny * C + nx; if (this.blocked[ni] || closed.has(ni)) continue;
        if (dx && dy && (this.blocked[cy * C + nx] || this.blocked[ny * C + cx])) continue;   // no corner cutting
        const ng = gs.get(cur) + (dx && dy ? Math.SQRT2 : 1);
        if (ng < gs.get(ni)) { G.set(ni, ng); F.set(ni, cur); heap.push(ni, ng + hfn(ni)); }
      }
    }
    if (from.get(gi) < 0) return null;
    const raw: Pt[] = []; for (let i = gi; i !== si && i >= 0; i = from.get(i)) raw.push([(i % C + 0.5) * cs, (Math.floor(i / C) + 0.5) * cs]);
    raw.reverse(); raw[raw.length - 1] = g;
    // string-pull: keep only the points we can't walk straight past
    const out: Pt[] = []; let ox = ax, oy = ay, k = 0;
    while (k < raw.length) {
      let far = k;
      for (let j = raw.length - 1; j > k; j--) if (this.clear(ox, oy, raw[j][0], raw[j][1])) { far = j; break; }
      out.push(raw[far]); [ox, oy] = raw[far]; k = far + 1;
    }
    return out;
  }
}

class Heap {
  private i: number[] = []; private p: number[] = [];
  get size() { return this.i.length; }
  push(v: number, pr: number) {
    const a = this.i, b = this.p; a.push(v); b.push(pr); let k = a.length - 1;
    while (k > 0) { const q = (k - 1) >> 1; if (b[q] <= b[k]) break; [a[q], a[k]] = [a[k], a[q]]; [b[q], b[k]] = [b[k], b[q]]; k = q; }
  }
  pop(): number {
    const a = this.i, b = this.p, top = a[0], lv = a.pop()!, lp = b.pop()!;
    if (a.length) {
      a[0] = lv; b[0] = lp; let k = 0;
      for (;;) {
        const l = 2 * k + 1, r = l + 1; let m = k;
        if (l < a.length && b[l] < b[m]) m = l; if (r < a.length && b[r] < b[m]) m = r;
        if (m === k) break; [a[m], a[k]] = [a[k], a[m]]; [b[m], b[k]] = [b[k], b[m]]; k = m;
      }
    }
    return top;
  }
}

/** A small path grid for one floor of one building (upstairs or a basement), in world coordinates. */
export class LocalNav {
  private n: Nav;
  constructor(readonly ox: number, readonly oy: number, w: number, h: number, solids: Rect[], passable: Rect[]) {
    const t = (r: Rect): Rect => [r[0] - ox, r[1] - oy, r[2] - ox, r[3] - oy];
    this.n = new Nav(w, h, solids.map(t), { passable: passable.map(t), cell: 0.25, radius: 0.24 });
  }
  walkable(x: number, y: number) { return this.n.walkable(x - this.ox, y - this.oy); }
  nearest(x: number, y: number, maxR = 6): Pt | null { const p = this.n.nearest(x - this.ox, y - this.oy, maxR); return p ? [p[0] + this.ox, p[1] + this.oy] : null; }
  path(ax: number, ay: number, bx: number, by: number): Pt[] | null {
    const p = this.n.path(ax - this.ox, ay - this.oy, bx - this.ox, by - this.oy, 6000); return p ? p.map((q) => [q[0] + this.ox, q[1] + this.oy] as Pt) : null;
  }
}
