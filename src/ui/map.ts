// The in-raid map (M): shows only what you've explored (the rest is hatched), the extracts by type, gunfire you've heard
// as fading rings, and where you are. No enemy tracking, and the raid keeps running while it's open.
import type { Extract } from '../game/world';

const CELL = 10;                       // explored cells, metres
export class MapScreen {
  el: HTMLDivElement; open = false; private cv: HTMLCanvasElement; private img = new Image(); private seen: Uint8Array; private cols: number; private rows: number;
  private heard: { x: number; y: number; t: number; kind: string }[] = []; private names: { name: string; area: string; rect: number[] }[];
  constructor(parent: HTMLElement, base: string, private W: number, private H: number, private extracts: Extract[], zones: { name: string; area: string; rect: number[] }[]) {
    this.img.src = `${base}willamette/map.webp`;
    this.cols = Math.ceil(W / CELL); this.rows = Math.ceil(H / CELL); this.seen = new Uint8Array(this.cols * this.rows);
    this.names = zones.filter((z) => ['area', 'farm', 'industrial', 'military', 'bridge', 'checkpoint', 'highway', 'town', 'riverbank', 'creek'].includes(z.area) && z.name !== 'Willamette Valley');
    this.el = document.createElement('div'); this.el.className = 'mapscr overlay';
    this.el.innerHTML = `<div class="mapscr-top"><b>WILLAMETTE VALLEY</b><span>M · close &nbsp; Explored ground is drawn; the rest is what you haven't seen. Rings are gunfire you heard.</span></div><canvas></canvas>`;
    this.cv = this.el.querySelector('canvas')!; parent.append(this.el);
  }
  /** Mark what you can see around you as explored (call a few times a second). */
  reveal(x: number, y: number, r: number) {
    for (let cy = Math.max(0, Math.floor((y - r) / CELL)); cy <= Math.min(this.rows - 1, Math.floor((y + r) / CELL)); cy++)
      for (let cx = Math.max(0, Math.floor((x - r) / CELL)); cx <= Math.min(this.cols - 1, Math.floor((x + r) / CELL)); cx++)
        if (Math.hypot((cx + 0.5) * CELL - x, (cy + 0.5) * CELL - y) < r) this.seen[cy * this.cols + cx] = 1;
  }
  hear(x: number, y: number, t: number, kind = 'shots') { this.heard.push({ x, y, t, kind }); if (this.heard.length > 60) this.heard.shift(); }
  toggle(on = !this.open) { this.open = on; this.el.classList.toggle('on', on); }
  draw(px: number, py: number, facing: number, now: number) {
    if (!this.open) return;
    const cv = this.cv, vw = Math.min(innerWidth - 80, 1500), s = Math.min(vw / this.W, (innerHeight - 140) / this.H);
    cv.width = Math.round(this.W * s); cv.height = Math.round(this.H * s); const g = cv.getContext('2d')!;
    g.imageSmoothingEnabled = true; if (this.img.complete) g.drawImage(this.img, 0, 0, cv.width, cv.height);
    // unexplored: dark with diagonal hatching
    g.save(); g.beginPath();
    for (let cy = 0; cy < this.rows; cy++) for (let cx = 0; cx < this.cols; cx++) if (!this.seen[cy * this.cols + cx]) g.rect(cx * CELL * s, cy * CELL * s, CELL * s + 0.6, CELL * s + 0.6);
    g.clip(); g.fillStyle = 'rgba(14,15,16,.86)'; g.fillRect(0, 0, cv.width, cv.height);
    g.strokeStyle = 'rgba(236,234,228,.07)'; g.lineWidth = 1;
    for (let i = -cv.height; i < cv.width; i += 9) { g.beginPath(); g.moveTo(i, cv.height); g.lineTo(i + cv.height, 0); g.stroke(); }
    g.restore();
    // place names you've been near
    g.font = '600 12px "Barlow Condensed", sans-serif'; g.textAlign = 'center';
    for (const z of this.names) {
      const cx = (z.rect[0] + z.rect[2]) / 2, cy = (z.rect[1] + z.rect[3]) / 2, k = Math.floor(cy / CELL) * this.cols + Math.floor(cx / CELL);
      if (!this.seen[k]) continue; g.fillStyle = 'rgba(236,234,228,.85)'; g.fillText(z.name.toUpperCase(), cx * s, cy * s);
    }
    // extracts by type (helicopter circle, vehicle square, on foot triangle, conditional dashed)
    for (const e of this.extracts) {
      const x = ((e.r[0] + e.r[2]) / 2) * s, y = ((e.r[1] + e.r[3]) / 2) * s; g.lineWidth = 2.5; g.strokeStyle = e.rule === 'closed' || e.rule === 'toll' ? '#ECEAE4' : '#E8772E';
      g.setLineDash(e.rule === 'closed' || e.rule === 'toll' ? [4, 3] : []); g.beginPath();
      if (e.kind === 'heli') g.arc(x, y, 8, 0, 6.29); else if (e.kind === 'vehicle') g.rect(x - 7, y - 7, 14, 14); else { g.moveTo(x, y - 9); g.lineTo(x + 9, y + 7); g.lineTo(x - 9, y + 7); g.closePath(); }
      g.stroke(); g.setLineDash([]); g.textAlign = 'left'; g.fillStyle = g.strokeStyle; g.fillText(e.name.toUpperCase(), x + 13, y + 4);
    }
    // gunfire you heard: rings that fade over two minutes
    for (const h of this.heard) {
      const age = now - h.t; if (age > 120) continue; const a = 1 - age / 120;
      g.strokeStyle = h.kind === 'shots' ? `rgba(224,72,62,${a})` : `rgba(236,234,228,${a * 0.7})`; g.lineWidth = 1.5;
      g.beginPath(); g.arc(h.x * s, h.y * s, 6 + (1 - a) * 10, 0, 6.29); g.stroke();
    }
    // you
    g.save(); g.translate(px * s, py * s); g.rotate(facing); g.fillStyle = '#E8772E'; g.beginPath(); g.moveTo(10, 0); g.lineTo(-6, 6); g.lineTo(-3, 0); g.lineTo(-6, -6); g.closePath(); g.fill(); g.restore();
  }
  destroy() { this.el.remove(); }
}
