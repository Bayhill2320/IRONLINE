// Player settings kept in this browser (localStorage may be missing; defaults always work).
export interface Settings { music: number; sfx: number; exploreMusic: boolean; seenIntro: boolean; adsToggle: boolean; leanToggle: boolean; shake: number; }

const KEY = 'ironline.settings.v1';
const defaults: Settings = { music: 0.7, sfx: 0.8, exploreMusic: true, seenIntro: false, adsToggle: false, leanToggle: false, shake: 1 };

function load(): Settings {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...defaults }; }
}

export const settings: Settings = load();

export function saveSettings() {
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* private mode: keep in memory */ }
}
