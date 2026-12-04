// The full Settings screen (main menu and pause menu): Gameplay, Controls, Video, Audio, Accessibility, Save, Changelog.
// Style A: plain text on a dark backdrop, one orange accent, no boxes. Every change applies and saves immediately.
import { ask, el } from './fx';
import { sfxClick } from '../audio';
import { ACTIONS, applyPreset, bound, DEFAULTS, keyLabel, keyName, Quality, resetSettings, saveSettings, settings, Settings } from '../settings';
import { CHANGELOG } from '../data/changelog';

type Tab = 'gameplay' | 'controls' | 'video' | 'audio' | 'access' | 'save' | 'changelog';
const TABS: [Tab, string][] = [['gameplay', 'GAMEPLAY'], ['controls', 'CONTROLS'], ['video', 'VIDEO'], ['audio', 'AUDIO'], ['access', 'ACCESSIBILITY'], ['save', 'SAVE'], ['changelog', 'CHANGELOG']];
export interface SaveHooks { exportSave?: () => void; importSave?: () => void; replayIntro?: () => void }
/** Profile export/import, set once by the game at start-up so Settings can offer them anywhere. */
export const saveHooks: SaveHooks = {};

export function openSettings(local: SaveHooks = {}, start: Tab = 'gameplay'): Promise<void> {
  const hooks: SaveHooks = { ...saveHooks, ...local };
  return new Promise((resolve) => {
    const root = el('div', 'setx'); document.body.append(root);
    let tab: Tab = start, listening: string | null = null;
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    const slider = (k: keyof Settings, label: string, min = 0, max = 1, step = 0.05, fmt = pct, note = '') =>
      `<div class="sx-row"><span>${label}${note ? `<small>${note}</small>` : ''}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${settings[k] as number}" data-s="${k}" aria-label="${label}"><b>${fmt(settings[k] as number)}</b></div>`;
    const toggle = (k: keyof Settings, label: string, on = 'ON', off = 'OFF', note = '') =>
      `<div class="sx-row"><span>${label}${note ? `<small>${note}</small>` : ''}</span><button type="button" data-t="${k}" class="${settings[k] ? 'on' : ''}">${settings[k] ? on : off}</button></div>`;
    const choice = (k: keyof Settings, label: string, opts: [string, string][], note = '') =>
      `<div class="sx-row"><span>${label}${note ? `<small>${note}</small>` : ''}</span><span class="sx-ch">${opts.map(([v, n]) => `<button type="button" data-c="${k}" data-v="${v}" class="${String(settings[k]) === v ? 'on' : ''}">${n}</button>`).join('')}</span></div>`;
    const views: Record<Tab, () => string> = {
      gameplay: () => `<h3>AIMING & MOVEMENT</h3>${toggle('adsToggle', 'Aim down sights (right mouse)', 'TOGGLE', 'HOLD')}${toggle('leanToggle', 'Lean (Q / E)', 'TOGGLE', 'HOLD')}${toggle('sprintToggle', 'Sprint (Shift)', 'TOGGLE', 'HOLD')}${toggle('crouchHold', 'Crouch (C)', 'HOLD', 'TOGGLE')}
        ${toggle('firePulse', '"About to fire" warning', 'ON', 'OFF', 'A red pulse on an enemy you can see who is about to shoot')}
        <h3>ENEMIES</h3>${choice('difficulty', 'Difficulty', [['easy', 'EASY'], ['normal', 'NORMAL'], ['hard', 'HARD']], 'How well enemies shoot and how fast they spot you')}
        <h3>FEEL</h3>${slider('shake', 'Screen shake')}${toggle('hints', 'Prompts and hints', 'SHOWN', 'HIDDEN', 'F · Door, F · Extract and similar')}
        <h3>STORY</h3><div class="sx-row"><span>Opening crawl</span><button type="button" data-a="intro">WATCH AGAIN</button></div>`,
      controls: () => `<h3>KEYBOARD</h3><p class="sx-p">Click a key, then press the new one. Esc cancels. Left mouse fires, right mouse aims, Esc pauses.</p>
        <div class="sx-keys">${ACTIONS.map(([a, n]) => `<div class="sx-row"><span>${n}</span><button type="button" data-k="${a}" class="${listening === a ? 'wait' : ''}${settings.binds[a] ? ' moved' : ''}">${listening === a ? 'PRESS A KEY…' : keyLabel(bound(a))}</button></div>`).join('')}</div>
        <div class="sx-row"><span></span><button type="button" data-a="keys">RESET ALL KEYS</button></div>`,
      video: () => `<h3>QUALITY</h3>${choice('quality', 'Preset', [['low', 'LOW'], ['medium', 'MEDIUM'], ['high', 'HIGH'], ['ultra', 'ULTRA'], ['custom', 'CUSTOM']], 'Low suits older laptops; Ultra is for a strong graphics card')}
        <h3>PERFORMANCE</h3>${slider('plants', 'Plant density', 0.2, 1, 0.05, pct, 'Grass, brush and bushes drawn around you')}${toggle('treeShadows', 'Tree shadows')}
        ${slider('lightRes', 'Lighting detail', 0.35, 0.75, 0.05, (v) => (v < 0.42 ? 'LOW' : v < 0.6 ? 'MEDIUM' : 'HIGH'), 'How sharp light and vision edges are')}${toggle('wind', 'Wind in grass and trees')}${toggle('showFps', 'FPS counter')}
        <h3>POST-PROCESSING</h3>${slider('bloom', 'Bloom', 0, 1, 0.05, pct, 'Glow around lights and muzzle flashes')}${slider('fog', 'Drifting fog')}${slider('grain', 'Film grain')}
        ${slider('vignette', 'Vignette', 0, 0.8)}${toggle('grading', 'Colour grading', 'ON', 'OFF', 'The muted autumn look')}`,
      audio: () => `<h3>VOLUME</h3>${slider('master', 'Master')}${slider('music', 'Music')}${slider('sfx', 'Effects')}
        <h3>MUSIC</h3>${toggle('exploreMusic', 'Exploration music in raids', 'ON', 'OFF', 'Fades out when the shooting starts')}`,
      access: () => `<h3>READABILITY</h3>${slider('uiScale', 'Interface size', 0.8, 1.4, 0.05, pct)}
        ${choice('colorBlind', 'Colour-blind palette', [['off', 'OFF'], ['protan', 'PROTAN'], ['deutan', 'DEUTAN'], ['tritan', 'TRITAN']], 'Changes the red and green used for danger and success')}
        <h3>COMFORT</h3>${toggle('reduceFlash', 'Fewer flashes', 'ON', 'OFF', 'Softer flashbangs, hit flashes and muzzle flashes')}${slider('shake', 'Screen shake')}`,
      save: () => `<h3>YOUR PROFILE</h3><p class="sx-p">Your stash, money and progress save in this browser automatically. Export a copy so clearing the browser never costs you anything.</p>
        <div class="sx-row"><span>Profile file</span><span class="sx-ch">${hooks.exportSave ? '<button type="button" data-a="export">EXPORT SAVE</button>' : ''}${hooks.importSave ? '<button type="button" data-a="import">IMPORT SAVE</button>' : ''}${!hooks.exportSave ? '<small class="dim">Available from the Hub and main menu</small>' : ''}</span></div>
        <h3>SETTINGS</h3><div class="sx-row"><span>Put every setting back to default</span><button type="button" data-a="reset">RESET SETTINGS</button></div>`,
      changelog: () => CHANGELOG.map((c) => `<div class="sx-log"><h4><b>${c.v}</b> ${c.name}<small>${c.date}</small></h4><ul>${c.items.map((i) => `<li>${i}</li>`).join('')}</ul></div>`).join(''),
    };
    const render = () => {
      const scroll = (root.querySelector('.sx-body') as HTMLElement | null)?.scrollTop ?? 0;
      root.innerHTML = `<div class="sx-top"><h2>SETTINGS</h2><div class="hm-tabs">${TABS.map(([t, n]) => `<span class="${t === tab ? 'on' : ''}" data-tab="${t}">${n}</span>`).join('')}</div><button type="button" class="sx-close" data-a="close">BACK · ESC</button></div>
        <div class="sx-body">${views[tab]()}</div>`;
      (root.querySelector('.sx-body') as HTMLElement).scrollTop = scroll;
    };
    const custom = () => { if (settings.quality !== 'custom') settings.quality = 'custom'; };
    const VIDEO_KEYS = ['plants', 'treeShadows', 'lightRes', 'bloom', 'fog', 'grain', 'grading', 'vignette', 'wind'];
    root.addEventListener('input', (e) => {
      const t = e.target as HTMLInputElement, k = t.dataset.s as keyof Settings; if (!k) return;
      (settings as unknown as Record<string, unknown>)[k] = +t.value; if (VIDEO_KEYS.includes(k)) custom();
      const b = t.nextElementSibling as HTMLElement; if (b) b.textContent = k === 'lightRes' ? (+t.value < 0.42 ? 'LOW' : +t.value < 0.6 ? 'MEDIUM' : 'HIGH') : pct(+t.value);
      saveSettings();
      if (VIDEO_KEYS.includes(k)) root.querySelectorAll('[data-c=quality]').forEach((q) => q.classList.toggle('on', (q as HTMLElement).dataset.v === 'custom'));
    });
    root.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('[data-tab],[data-t],[data-c],[data-k],[data-a]') as HTMLElement | null; if (!t) return;
      sfxClick();
      if (t.dataset.tab) { tab = t.dataset.tab as Tab; listening = null; return render(); }
      if (t.dataset.t) { const k = t.dataset.t as keyof Settings; (settings as unknown as Record<string, unknown>)[k] = !settings[k]; if (VIDEO_KEYS.includes(k)) custom(); saveSettings(); return render(); }
      if (t.dataset.c) {
        const k = t.dataset.c as keyof Settings, v = t.dataset.v!;
        if (k === 'quality') { if (v !== 'custom') applyPreset(v as Exclude<Quality, 'custom'>); else { settings.quality = 'custom'; saveSettings(); } }
        else { (settings as unknown as Record<string, unknown>)[k] = v; saveSettings(); }
        return render();
      }
      if (t.dataset.k) { listening = listening === t.dataset.k ? null : t.dataset.k; return render(); }
      const a = t.dataset.a;
      if (a === 'close') return close();
      if (a === 'keys') { settings.binds = {}; saveSettings(); return render(); }
      if (a === 'reset') { void ask('Put every setting back to its default? (Your profile is not touched.)', 'RESET').then((ok) => { if (ok) { resetSettings(); render(); } }); return; }
      if (a === 'export') return hooks.exportSave?.();
      if (a === 'import') return hooks.importSave?.();
      if (a === 'intro') { close(); hooks.replayIntro?.(); }
    });
    const key = (e: KeyboardEvent) => {
      if (listening) {
        e.preventDefault(); e.stopPropagation();
        if (e.key !== 'Escape') {
          const k = keyName(e);
          if (k) {
            // swap: whatever used this key takes over the old key, so nothing is ever left unbound
            const old = bound(listening), clash = ACTIONS.find(([act]) => act !== listening && bound(act) === k);
            if (clash) settings.binds[clash[0]] = old;
            settings.binds[listening] = k;
            for (const [act] of ACTIONS) if (settings.binds[act] === act) delete settings.binds[act];
            saveSettings();
          }
        }
        listening = null; render(); return;
      }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    };
    addEventListener('keydown', key, true);
    function close() { removeEventListener('keydown', key, true); root.remove(); resolve(); }
    render();
    void DEFAULTS;
  });
}
