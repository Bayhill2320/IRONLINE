// Screen overlays that sit between the game and the HUD: crosshair, blood at the edges, debug readout.
import { el } from './fx';

/** Crosshair at the mouse. Four ticks sit on the edge of the shot cone, so you see the spread open and close. */
export class Crosshair {
  root = el('div', 'xh', '<i class="t"></i><i class="r"></i><i class="b"></i><i class="l"></i><b></b>');
  constructor(parent: HTMLElement) { parent.append(this.root); }
  set(x: number, y: number, radiusPx: number, ads: boolean, visible = true) {
    const r = Math.max(5, Math.min(260, radiusPx));
    this.root.style.transform = `translate(${x}px, ${y}px)`;
    this.root.style.setProperty('--r', `${r}px`);
    this.root.classList.toggle('ads', ads); this.root.style.opacity = visible ? '1' : '0';
  }
  destroy() { this.root.remove(); }
}

/** Blood creeping in from the screen edges as you get hurt (sits under the HUD, never covers it). */
export class BloodVignette {
  root = el('div', 'blood', '<svg aria-hidden="true"><filter id="bn"><feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="4" seed="7"/><feColorMatrix values="0 0 0 0 0.35  0 0 0 0 0.01  0 0 0 0 0.01  0 0 0 2.4 -0.9"/></filter><rect width="100%" height="100%" filter="url(#bn)"/></svg>');
  private level = 0; private pulse = 0;
  constructor(parent: HTMLElement) { parent.append(this.root); }
  /** hurt 0..1 (lasting injuries), flash adds a short spike after a hit. */
  update(hurt: number, flash: number, dt: number, beat: boolean) {
    const target = Math.min(1, hurt + flash);
    this.level += (target - this.level) * Math.min(1, dt * (target > this.level ? 8 : 0.8));
    if (beat) this.pulse = 1; this.pulse = Math.max(0, this.pulse - dt * 2.5);
    const k = this.level * (0.9 + 0.1 * this.pulse);
    this.root.style.setProperty('--k', k.toFixed(3));
    document.getElementById('game')!.style.filter = k > 0.02 ? `saturate(${(1 - 0.55 * k).toFixed(2)}) brightness(${(1 - 0.12 * k).toFixed(2)})` : '';
  }
  destroy() { this.root.remove(); document.getElementById('game')!.style.filter = ''; }
}

/** `~` debug readout (dev builds, or add #debug to the address). */
export class Debug {
  root = el('pre', 'dbg'); on = false;
  static allowed = import.meta.env.DEV || location.hash.includes('debug');
  constructor(parent: HTMLElement) { parent.append(this.root); this.root.style.display = 'none'; }
  toggle() { if (!Debug.allowed) return; this.on = !this.on; this.root.style.display = this.on ? 'block' : 'none'; }
  set(lines: Record<string, string | number>) { if (this.on) this.root.textContent = Object.entries(lines).map(([k, v]) => `${k.padEnd(10)} ${v}`).join('\n'); }
  destroy() { this.root.remove(); }
}
