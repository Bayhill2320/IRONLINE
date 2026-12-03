// Draws the ground in square chunks off the main thread.
// Each pixel looks up the material map (0.5 m cells) at a slightly wobbled position, so neighbouring materials meet
// along a ragged, dithered edge (floors are flagged "crisp" and never wobble), then samples that material's 6 m seamless
// tile. Every 8 m the tile is shifted by a random offset (also dithered at the seams) so big fields never visibly repeat.
/// <reference lib="webworker" />
export {};
type Init = { type: 'init'; base: string; splat: string; mats: string[]; tile: number; res: number; w: number; h: number; ppm: number; soft?: number[] };
type Req = { type: 'chunk'; id: string; cx: number; cy: number; size: number };
let mats: Uint32Array[] = []; let splat!: Uint8Array; let SW = 0, SH = 0, TILE = 576, CELL = 48, PPM = 96;
const N = 256; let noiseA!: Float32Array, noiseB!: Float32Array, noiseC!: Float32Array;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16 - 0.5);
const queue: Req[] = []; let ready = false; let soft: number[] = [];

function hash(x: number, y: number, s: number) { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
function smoothNoise(seed: number, cell: number) {
  const out = new Float32Array(N * N), g = N / cell;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const fx = x / cell, fy = y / cell, ix = Math.floor(fx), iy = Math.floor(fy); let tx = fx - ix, ty = fy - iy; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    const a = hash(ix % g, iy % g, seed), b = hash((ix + 1) % g, iy % g, seed), c = hash(ix % g, (iy + 1) % g, seed), d = hash((ix + 1) % g, (iy + 1) % g, seed);
    out[y * N + x] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }
  return out;
}
const nz = (n: Float32Array, x: number, y: number) => n[((y & (N - 1)) * N) + (x & (N - 1))];

async function pixels(url: string, w?: number): Promise<{ data: Uint8ClampedArray; w: number; h: number }> {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(bmp, 0, 0);
  void w; return { data: g.getImageData(0, 0, bmp.width, bmp.height).data, w: bmp.width, h: bmp.height };
}

async function init(m: Init) {
  TILE = m.tile; PPM = m.ppm; CELL = Math.round(m.res * m.ppm); soft = m.soft ?? [];
  noiseA = smoothNoise(1, 32); noiseB = smoothNoise(2, 32); noiseC = smoothNoise(3, 16);
  const sp = await pixels(m.base + m.splat); SW = sp.w; SH = sp.h; splat = new Uint8Array(SW * SH);
  for (let i = 0; i < SW * SH; i++) splat[i] = sp.data[i * 4];
  mats = await Promise.all(m.mats.map(async (k) => { const p = await pixels(`${m.base}willamette/tiles/${k}.webp`); return new Uint32Array(p.data.buffer.slice(0)); }));
  ready = true; (self as unknown as Worker).postMessage({ type: 'ready', splat }, []);
  while (queue.length) draw(queue.shift()!);
}

function draw(r: Req) {
  const S = r.size, out = new Uint32Array(S * S), x0 = r.cx * S, y0 = r.cy * S, T = TILE, MACRO = 8 * PPM;
  for (let py = 0; py < S; py++) {
    const wy = y0 + py;
    for (let px = 0; px < S; px++) {
      const wx = x0 + px, b = BAYER[((wy & 3) << 2) | (wx & 3)];
      // ragged edges: wobble the lookup by up to ~0.9 m with smooth noise, plus a dither so the seam breaks into pixels
      const jx = (nz(noiseA, wx >> 4, wy >> 4) - 0.5) * 150 + (nz(noiseC, wx >> 3, wy >> 3) - 0.5) * 44 + b * 22 + (hash(wx >> 2, wy >> 2, 7) - 0.5) * 14;
      const jy = (nz(noiseB, wx >> 4, wy >> 4) - 0.5) * 150 + (nz(noiseC, (wy >> 3) + 97, (wx >> 3) + 31) - 0.5) * 44 - b * 22 + (hash(wx >> 2, wy >> 2, 9) - 0.5) * 14;
      let cxl = Math.floor(wx / CELL), cyl = Math.floor(wy / CELL);
      cxl = cxl < 0 ? 0 : cxl >= SW ? SW - 1 : cxl; cyl = cyl < 0 ? 0 : cyl >= SH ? SH - 1 : cyl;
      let v = splat[cyl * SW + cxl];
      if (!(v & 0x80)) {
        // natural ground blends wide and soft, roads and pavements stay tighter
        const k = soft[v & 0x7f] ?? 0.6;
        let qx = Math.floor((wx + jx * k) / CELL), qy = Math.floor((wy + jy * k) / CELL);
        qx = qx < 0 ? 0 : qx >= SW ? SW - 1 : qx; qy = qy < 0 ? 0 : qy >= SH ? SH - 1 : qy;
        const q = splat[qy * SW + qx]; if (!(q & 0x80)) v = q;
      }
      const mat = mats[v & 0x7f] ?? mats[0];
      // per-8 m tile offset (dithered between macro cells) so a field never shows its 6 m repeat
      const mx = Math.floor((wx + jx * 2) / MACRO), my = Math.floor((wy + jy * 2) / MACRO);
      const ox = Math.floor(hash(mx, my, 3) * T), oy = Math.floor(hash(mx, my, 5) * T);
      let tx = (wx + ox) % T, ty = (wy + oy) % T; if (tx < 0) tx += T; if (ty < 0) ty += T;
      let c = mat[ty * T + tx];
      // broad light and colour drift across the land (±7 %), none indoors
      if (!(v & 0x80)) {
        // gentle rises and hollows: light the land from the upper left using the slope of a broad height field
        const hx = wx >> 8, hy = wy >> 8, fx = (wx & 255) / 256, fy = (wy & 255) / 256;
        const h = (i: number, j: number) => nz(noiseB, i, j);
        const H = (i: number, j: number) => (h(i, j) * (1 - fx) + h(i + 1, j) * fx) * (1 - fy) + (h(i, j + 1) * (1 - fx) + h(i + 1, j + 1) * fx) * fy;
        const slope = (H(hx - 1, hy) - H(hx + 1, hy)) * 0.9 + (H(hx, hy - 1) - H(hx, hy + 1)) * 1.1;
        const k = (0.93 + nz(noiseC, wx >> 7, wy >> 7) * 0.14) * (1 + slope * 0.55);
        const R = Math.min(255, (c & 0xff) * k), G = Math.min(255, ((c >> 8) & 0xff) * k), B = Math.min(255, ((c >> 16) & 0xff) * k * 0.98);
        c = (0xff << 24) | (B << 16) | (G << 8) | R;
      }
      out[py * S + px] = c | 0xff000000;
    }
  }
  const cv = new OffscreenCanvas(S, S), g = cv.getContext('2d')!; g.putImageData(new ImageData(new Uint8ClampedArray(out.buffer), S, S), 0, 0);
  const bmp = cv.transferToImageBitmap();
  (self as unknown as Worker).postMessage({ type: 'chunk', id: r.id, bmp }, [bmp]);
}

self.onmessage = (e: MessageEvent<Init | Req>) => {
  const m = e.data;
  if (m.type === 'init') void init(m);
  else if (ready) draw(m); else queue.push(m);
};
