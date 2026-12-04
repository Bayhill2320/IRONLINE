// Shared pieces for the front-end screens: the IRONLINE logo and the ash/ember particle canvas.

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e;
}

/** Spray-stencil logo. mode 'go' animates it in; 'static' shows it finished. */
export function logo(mode: 'go' | 'static' | 'idle' = 'static'): HTMLDivElement {
  const w = el('div', 'iw' + (mode === 'idle' ? '' : ' ' + mode));
  w.innerHTML = 'IRONLINE'.split('').map((ch, i) =>
    `<span class="${i === 7 ? 'dying' : ch === 'I' ? 'ii' : ''}" style="animation-delay:${(i * 0.42).toFixed(2)}s${i === 7 ? ',2.94s' : ''}">${ch}</span>`).join('')
    + [[17, 0.55], [44, 0.3], [63, 0.75], [86, 0.4]].map(([x, h], i) =>
      `<i class="drip" style="left:${x}%;height:${h}em;animation-delay:${1.2 + i * 0.9}s"></i>`).join('');
  return w;
}

interface Fx { ash: number; embers: number; }
/** Ash falling, embers rising. Returns a setter for the amounts and a stop function. */
export function particles(canvas: HTMLCanvasElement, amt: Fx = { ash: 0.6, embers: 0 }) {
  const cx = canvas.getContext('2d')!;
  let W = 0, H = 0, run = true, last = performance.now();
  const size = () => { W = canvas.width = canvas.clientWidth; H = canvas.height = canvas.clientHeight; };
  size(); const ro = new ResizeObserver(size); ro.observe(canvas);
  const ash = Array.from({ length: 150 }, () => ({ x: Math.random(), y: Math.random(), s: 1 + Math.random() * 2.4, v: 0.012 + Math.random() * 0.03, w: Math.random() * 6.3, r: Math.random() * 6.3 }));
  const emb = Array.from({ length: 80 }, () => ({ x: Math.random(), y: 1 + Math.random() * 0.3, v: 0.03 + Math.random() * 0.05, life: Math.random(), dx: (Math.random() - 0.5) * 0.02, s: 1 + Math.random() * 2.5 }));
  const frame = (t: number) => {
    if (!run) return;
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    cx.clearRect(0, 0, W, H);
    ash.forEach((p, i) => {
      p.y += p.v * dt; p.x += (Math.sin((p.w += dt * 0.7)) * 0.005 - 0.004) * dt; p.r += dt;
      if (p.y > 1.02) { p.y = -0.02; p.x = Math.random() * 1.1; }
      if (i / ash.length < amt.ash) { cx.fillStyle = 'rgba(125,120,112,.55)'; cx.save(); cx.translate(p.x * W, p.y * H); cx.rotate(p.r); cx.fillRect(-p.s, -p.s * 0.4, p.s * 2, p.s * 0.8); cx.restore(); }
    });
    emb.forEach((p, i) => {
      p.y -= p.v * dt; p.x += p.dx * dt; p.life -= dt * 0.12;
      if (p.life <= 0 || p.y < 0.2) { p.y = 1 + Math.random() * 0.06; p.x = 0.12 + Math.random() * 0.76; p.life = 0.6 + Math.random() * 0.4; }
      if (i / emb.length < amt.embers) {
        const a = Math.max(0, p.life) * (0.6 + 0.4 * Math.sin(t / 110 + i));
        cx.fillStyle = `rgba(255,${120 + (i % 5) * 12},50,${a})`; cx.shadowColor = 'rgba(255,90,20,.9)'; cx.shadowBlur = 8;
        cx.fillRect(p.x * W, p.y * H, p.s, p.s); cx.shadowBlur = 0;
      }
    });
    if (amt.embers > 0) {
      const g = cx.createRadialGradient(W / 2, H * 1.1, 50, W / 2, H * 1.1, H * 0.8);
      g.addColorStop(0, `rgba(255,90,20,${0.16 * amt.embers})`); g.addColorStop(1, 'rgba(255,90,20,0)');
      cx.fillStyle = g; cx.fillRect(0, H * 0.3, W, H * 0.7);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return { set(a: Partial<Fx>) { Object.assign(amt, a); }, stop() { run = false; ro.disconnect(); } };
}

/** Resolve after ms, or early if the player presses a key / clicks (when skippable). */
export function wait(ms: number, skippable = false): Promise<void> {
  return new Promise((res) => {
    const done = () => { clearTimeout(t); removeEventListener('keydown', done); removeEventListener('pointerdown', done); res(); };
    const t = setTimeout(done, ms);
    if (skippable) { addEventListener('keydown', done); addEventListener('pointerdown', done); }
  });
}

/**
 * An in-game "are you sure?" box. Browser pop-ups (confirm/alert) are blocked when the game runs inside the
 * claude.ai page, so they silently answered "no"; this works everywhere. Resolves true for the first button.
 */
export function ask(text: string, yes = 'YES', no = 'CANCEL'): Promise<boolean> {
  return new Promise((res) => {
    const box = el('div', 'askbox overlay', `<div><p>${text}</p><nav><button type="button" data-a="y">${yes}</button>${no ? `<button type="button" data-a="n" class="dim">${no}</button>` : ''}</nav></div>`);
    const done = (v: boolean) => { removeEventListener('keydown', key, true); box.remove(); res(v); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } if (e.key === 'Enter') { e.stopPropagation(); done(true); } };
    box.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('button') as HTMLElement | null; if (b) done(b.dataset.a === 'y'); });
    addEventListener('keydown', key, true);
    document.body.append(box); (box.querySelector('button') as HTMLButtonElement).focus();
  });
}
/** A message with just OK (replaces window.alert). */
export const tell = (text: string) => ask(text, 'OK', '').then(() => undefined);
