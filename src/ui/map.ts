// The in-raid map (M): shows only what you've explored (the rest is hatched), the extracts by type, gunfire you've heard
// as fading rings, and where you are. No enemy tracking, and the raid keeps running while it's open.
import type { Extract } from '../game/world';

const CELL = 10;                       // explored cells, metres
const SEEN_KEY = 'ironline.map.willamette', PIN_KEY = 'ironline.pins.willamette', EX_KEY = 'ironline.pinx';
const ls = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* blocked */ } } };
export interface Pin { x: number; y: number; note: string }
/** The extract pinned to the HUD compass (by name), shared with the raid. */
export const pinnedExtract = () => ls.get(EX_KEY);
export class MapScreen {
  el: HTMLDivElement; open = false; private cv: HTMLCanvasElement; private img = new Image(); private seen: Uint8Array; private cols: number; private rows: number;
  private heard: { x: number; y: number; t: number; kind: string }[] = []; pins: Pin[] = []; private s = 1; private input: HTMLInputElement; private saveT = 0; private names: { name: string; area: string; rect: number[] }[];
  constructor(parent: HTMLElement, base: string, private W: number, private H: number, private extracts: Extract[], zones: { name: string; area: string; rect: number[] }[]) {
    this.img.src = `${base}willamette/map.webp`;
    this.cols = Math.ceil(W / CELL); this.rows = Math.ceil(H / CELL); this.seen = new Uint8Array(this.cols * this.rows);
    this.names = zones.filter((z) => ['area', 'farm', 'industrial', 'military', 'bridge', 'checkpoint', 'highway', 'town', 'riverbank', 'creek'].includes(z.area) && z.name !== 'Willamette Valley');
    this.el = document.createElement('div'); this.el.className = 'mapscr overlay';
    this.el.innerHTML = `<div class="mapscr-top"><b>WILLAMETTE VALLEY</b><span>M · close &nbsp; Explored ground is remembered between raids. Click: drop a pin with a note · click a pin to remove it · click an extract to pin it to your compass.</span></div><canvas></canvas>`;
    this.cv = this.el.querySelector('canvas')!; parent.append(this.el);
    // 0.6.5: what you've explored is remembered between raids, and so are your pins
    const old = ls.get(SEEN_KEY); if (old) { const b = atob(old); for (let i = 0; i < this.seen.length && i >> 3 < b.length; i++) this.seen[i] = (b.charCodeAt(i >> 3) >> (i & 7)) & 1; }
    try { this.pins = JSON.parse(ls.get(PIN_KEY) || '[]'); } catch { this.pins = []; }
    this.input = document.createElement('input'); this.input.className = 'map-note'; this.input.placeholder = 'Note · Enter to save'; this.el.append(this.input);
    this.cv.addEventListener('click', (e) => this.click(e));
    this.input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { const p = this.pins[this.pins.length - 1]; if (p && e.key === 'Enter') p.note = this.input.value.slice(0, 40); this.input.classList.remove('on'); this.input.blur(); this.persist(); } });
  }
  /** Click: on an extract pins it to your compass; on a pin removes it; anywhere else drops a pin you can name. */
  private click(e: MouseEvent) {
    const r = this.cv.getBoundingClientRect(), x = (e.clientX - r.left) / this.s, y = (e.clientY - r.top) / this.s;
    const ex = this.extracts.find((q) => Math.hypot((q.r[0] + q.r[2]) / 2 - x, (q.r[1] + q.r[3]) / 2 - y) < 14 / this.s);
    if (ex) { ls.set(EX_KEY, pinnedExtract() === ex.name ? '' : ex.name); return; }
    const near = this.pins.findIndex((p) => Math.hypot(p.x - x, p.y - y) < 10 / this.s);
    if (near >= 0) { this.pins.splice(near, 1); this.persist(); return; }
    this.pins.push({ x, y, note: '' }); this.persist();
    this.input.value = ''; this.input.style.left = `${e.clientX + 10}px`; this.input.style.top = `${e.clientY - 12}px`; this.input.classList.add('on'); setTimeout(() => this.input.focus(), 0);
  }
  /** Save explored ground and pins (also called every few seconds from the raid). */
  persist() {
    let b = ''; for (let i = 0; i < this.seen.length; i += 8) { let c = 0; for (let k = 0; k < 8; k++) c |= (this.seen[i + k] ?? 0) << k; b += String.fromCharCode(c); }
    ls.set(SEEN_KEY, btoa(b)); ls.set(PIN_KEY, JSON.stringify(this.pins));
  }
  tick(dt: number) { if ((this.saveT += dt) > 10) { this.saveT = 0; this.persist(); } }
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
    const cv = this.cv, vw = Math.min(innerWidth - 80, 1500), s = Math.min(vw / this.W, (innerHeight - 140) / this.H); this.s = s;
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
      if (pinnedExtract() === e.name) { g.fillStyle = 'rgba(232,119,46,.25)'; g.beginPath(); g.arc(x, y, 16, 0, 6.29); g.fill(); }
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
    // your pins and notes
    for (const p of this.pins) {
      g.fillStyle = '#E8772E'; g.beginPath(); g.moveTo(p.x * s, p.y * s); g.lineTo(p.x * s - 5, p.y * s - 11); g.lineTo(p.x * s + 5, p.y * s - 11); g.closePath(); g.fill();
      if (p.note) { g.textAlign = 'left'; g.fillStyle = 'rgba(236,234,228,.9)'; g.fillText(p.note, p.x * s + 8, p.y * s - 6); }
    }
    // you
    g.save(); g.translate(px * s, py * s); g.rotate(facing); g.fillStyle = '#E8772E'; g.beginPath(); g.moveTo(10, 0); g.lineTo(-6, 6); g.lineTo(-3, 0); g.lineTo(-6, -6); g.closePath(); g.fill(); g.restore();
  }
  destroy() { this.persist(); this.el.remove(); }
}
