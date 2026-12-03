// Title card: the logo sprays on over the drained Marlow scene; any key continues.
import { el, logo, particles, wait } from './fx';

export async function title(root: HTMLElement): Promise<void> {
  const s = el('div', 'screen title fade-in');
  const bg = el('img', 'bg') as HTMLImageElement; bg.src = import.meta.env.BASE_URL + 'assets/img/menu_dusk.png'; bg.alt = '';
  const cv = el('canvas', 'fx') as HTMLCanvasElement;
  const center = el('div', 'center');
  const lg = logo('go'); lg.style.setProperty('--fs', 'clamp(72px, 10vw, 170px)');
  const press = el('div', 'press', 'Press any key');
  center.append(lg, press);
  s.append(bg, cv, center, el('div', 'vig'));
  root.append(s);
  const fx = particles(cv, { ash: 0.8, embers: 1 });
  await wait(4200);
  press.classList.add('on');
  await new Promise<void>((res) => {
    const go = () => { removeEventListener('keydown', go); removeEventListener('pointerdown', go); res(); };
    addEventListener('keydown', go); addEventListener('pointerdown', go);
  });
  fx.stop(); s.remove();
}
