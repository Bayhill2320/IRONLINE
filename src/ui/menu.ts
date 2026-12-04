// Main menu over Marlow at dusk. Plain text list; keyboard, mouse and gamepad-style up/down/enter.
import { el, logo, particles } from './fx';
import { MENU_TRACKS, playMusic, setMusicVolume, sfxClick } from '../audio';
import { settings, saveSettings } from '../settings';
import { openSettings as openScreen } from './settingsScreen';

export type MenuChoice = 'deploy' | 'intro' | 'hub' | 'operator' | 'gunsmith' | 'traders';

const RUMOURS = [
  '…convoy smoke on I-5 north of Marlow. Stay off the overpass.',
  '…someone is running a generator out at the Dahl farm. Lights at night.',
  '…the elevator is manned again. Don\'t cross the seed fields in daylight.',
  '…Kessler\'s people were buying 5.56 at Doyle\'s. Expect them on the highway.',
];

export function menu(root: HTMLElement, opts: { music: boolean }): Promise<MenuChoice> {
  return new Promise((resolve) => {
    if (opts.music) playMusic(MENU_TRACKS, { volume: 0.8, fade: 2500 });
    const s = el('div', 'screen menu fade-in');
    const bg = el('img', 'bg') as HTMLImageElement; bg.src = import.meta.env.BASE_URL + 'assets/img/menu_dusk.png'; bg.alt = '';
    const cv = el('canvas', 'fx') as HTMLCanvasElement;
    const lg = logo('static'); lg.classList.add('logo');
    const items: [string, string, boolean][] = [
      ['CONTINUE', 'Hub · stash, traders, insurance', true], ['DEPLOY', 'Willamette Valley', true], ['OPERATOR', '', true],
      ['GUNSMITH', '', true], ['TRADERS', '', true], ['SETTINGS', '', true]];
    const nav = el('nav'); nav.setAttribute('aria-label', 'Main menu');
    nav.innerHTML = items.map(([n, h, on], i) => `<button type="button" data-i="${i}" class="${i === 0 ? 'sel' : ''}${on ? '' : ' off'}"><span class="tick"></span><span class="lbl">${n}${h ? `<span class="hint">${h}</span>` : ''}</span></button>`).join('');
    const toast = el('div', 'toast');
    const radio = el('div', 'radio', `<b>RADIO · 17:20</b><span>${RUMOURS[Math.floor(Math.random() * RUMOURS.length)]}</span>`);
    const foot = el('div', 'foot', '<span>SOLO · SLOT 1</span><span>BUILD 0.6.5</span><span>↑↓ ENTER · ESC back</span>');
    s.append(bg, el('div', 'shade'), cv, lg, nav, radio, foot, toast);
    root.append(s);
    const fx = particles(cv, { ash: 0.35, embers: 0 });
    const btns = [...nav.querySelectorAll('button')] as HTMLButtonElement[];
    let sel = 0, panel: HTMLElement | null = null;
    const select = (i: number) => { sel = (i + btns.length) % btns.length; btns.forEach((b, k) => b.classList.toggle('sel', k === sel)); btns[sel].focus({ preventScroll: true }); };
    const say = (t: string) => { toast.textContent = t; toast.classList.add('on'); setTimeout(() => toast.classList.remove('on'), 1800); };
    const close = (c: MenuChoice) => { removeEventListener('keydown', key); fx.stop(); s.remove(); resolve(c); };
    let inSettings = false;
    const openSettings = async () => {
      inSettings = true; let intro = false;
      await openScreen({ replayIntro: () => { intro = true; } });
      inSettings = false; setMusicVolume(); if (intro) close('intro'); else select(sel);
    };
    const activate = (i: number) => {
      sfxClick();
      const [n, , on] = items[i];
      if (!on) return say(`${n.charAt(0) + n.slice(1).toLowerCase()} isn't in this build yet.`);
      if (n === 'SETTINGS') return void openSettings();
      close(n === 'CONTINUE' ? 'hub' : n === 'DEPLOY' ? 'deploy' : (n.toLowerCase() as MenuChoice));
    };
    btns.forEach((b, i) => { b.addEventListener('click', () => activate(i)); b.addEventListener('mouseenter', () => select(i)); });
    const key = (e: KeyboardEvent) => {
      if (inSettings) return;
      if (e.key === 'ArrowDown' || e.key === 's') { e.preventDefault(); select(sel + 1); sfxClick(); }
      else if (e.key === 'ArrowUp' || e.key === 'w') { e.preventDefault(); select(sel - 1); sfxClick(); }
      else if (e.key === 'Enter' && document.activeElement?.tagName !== 'INPUT') { e.preventDefault(); activate(sel); }
      else if (e.key === 'Escape' && panel) { panel.remove(); panel = null; }
    };
    addEventListener('keydown', key);
    select(0);
  });
}
