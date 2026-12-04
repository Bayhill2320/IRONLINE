// Player settings kept in this browser (localStorage may be missing; defaults always work).
export type Quality = 'low' | 'medium' | 'high' | 'ultra' | 'custom';
export type ColorBlind = 'off' | 'protan' | 'deutan' | 'tritan';
export interface Settings {
  // audio
  master: number; music: number; sfx: number; exploreMusic: boolean;
  // gameplay
  seenIntro: boolean; adsToggle: boolean; leanToggle: boolean; shake: number; hints: boolean; sprintToggle: boolean; crouchHold: boolean; firePulse: boolean;
  difficulty: 'easy' | 'normal' | 'hard';   // enemy accuracy and how fast they spot you
  // controls: action (its default key) → the key it's bound to now
  binds: Record<string, string>;
  // video / performance
  quality: Quality; plants: number; treeShadows: boolean; lightRes: number;
  bloom: number; fog: number; grain: number; grading: boolean; vignette: number; wind: boolean; showFps: boolean;
  // accessibility
  uiScale: number; colorBlind: ColorBlind; reduceFlash: boolean;
}

const KEY = 'ironline.settings.v1';
export const PRESETS: Record<Exclude<Quality, 'custom'>, Partial<Settings>> = {
  low: { plants: 0.35, treeShadows: false, lightRes: 0.35, bloom: 0, fog: 0, grain: 0, grading: false, vignette: 0, wind: false },
  medium: { plants: 0.65, treeShadows: true, lightRes: 0.5, bloom: 0.25, fog: 0.4, grain: 0, grading: true, vignette: 0.25, wind: true },
  high: { plants: 0.9, treeShadows: true, lightRes: 0.5, bloom: 0.45, fog: 0.6, grain: 0.25, grading: true, vignette: 0.35, wind: true },
  ultra: { plants: 1, treeShadows: true, lightRes: 0.75, bloom: 0.6, fog: 0.8, grain: 0.35, grading: true, vignette: 0.4, wind: true },
};
const defaults: Settings = {
  master: 1, music: 0.7, sfx: 0.8, exploreMusic: true,
  seenIntro: false, adsToggle: false, leanToggle: false, shake: 1, hints: true, sprintToggle: false, crouchHold: false, firePulse: false, difficulty: 'normal',
  binds: {},
  quality: 'high', plants: 0.9, treeShadows: true, lightRes: 0.5, bloom: 0.45, fog: 0.6, grain: 0.25, grading: true, vignette: 0.35, wind: true, showFps: false,
  uiScale: 1, colorBlind: 'off', reduceFlash: false,
};
export const DEFAULTS: Readonly<Settings> = defaults;

function load(): Settings {
  try { const s = { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; s.binds = { ...(s.binds ?? {}) }; return s; } catch { return { ...defaults, binds: {} }; }
}

export const settings: Settings = load();

const listeners = new Set<() => void>();
/** Call `fn` whenever a setting changes (returns a function that stops listening). */
export function onSettings(fn: () => void) { listeners.add(fn); return () => listeners.delete(fn); }

export function saveSettings() {
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* private mode: keep in memory */ }
  applyPage(); for (const fn of listeners) fn();
}
export function applyPreset(q: Exclude<Quality, 'custom'>) { Object.assign(settings, PRESETS[q]); settings.quality = q; saveSettings(); }
export function resetSettings() { const keep = settings.seenIntro; Object.assign(settings, { ...defaults, binds: {}, seenIntro: keep }); saveSettings(); }

// ---------------------------------------------------------------- controls
/** Rebindable actions, by their default key. Mouse buttons (fire, aim) and Esc stay fixed. */
export const ACTIONS: [string, string][] = [
  ['W', 'Move forward'], ['S', 'Move back'], ['A', 'Move left'], ['D', 'Move right'], ['SHIFT', 'Sprint'], ['C', 'Crouch'], ['Z', 'Prone'],
  ['Q', 'Lean left'], ['E', 'Lean right'], ['F', 'Interact · doors, loot, stairs, extract'], ['R', 'Reload'], ['X', 'Fire mode'], ['T', 'Check magazine'],
  ['ONE', 'Primary weapon'], ['TWO', 'Sidearm'], ['G', 'Throw grenade (hold)'], ['B', 'Next grenade type'], ['L', 'Flashlight'], ['V', 'Melee · kick a locked door'], ['ALT', 'Quiet walk (hold)'], ['SPACE', 'Clamber over a low wall'], ['N', 'Night vision'], ['K', 'Weapon laser'],
  ['FOUR', 'Bandage'], ['SEVEN', 'Painkillers'], ['TAB', 'Inventory'], ['M', 'Map'], ['H', 'Hide HUD'], ['BACKTICK', 'Debug overlay'],
];
export const bound = (action: string) => settings.binds[action] ?? action;
const NUM = ['ZERO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE'];
/** A browser key event → the key name the game uses. */
export function keyName(e: KeyboardEvent): string | null {
  const c = e.code;
  if (/^Key[A-Z]$/.test(c)) return c.slice(3);
  if (/^Digit\d$/.test(c)) return NUM[+c.slice(5)];
  if (/^Numpad\d$/.test(c)) return 'NUMPAD_' + NUM[+c.slice(6)];
  if (/^F\d+$/.test(c)) return c;
  const m: Record<string, string> = { ShiftLeft: 'SHIFT', ShiftRight: 'SHIFT', ControlLeft: 'CTRL', ControlRight: 'CTRL', AltLeft: 'ALT', AltRight: 'ALT', Space: 'SPACE', Tab: 'TAB',
    Backquote: 'BACKTICK', CapsLock: 'CAPS_LOCK', ArrowUp: 'UP', ArrowDown: 'DOWN', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT', Enter: 'ENTER', Backspace: 'BACKSPACE',
    Minus: 'MINUS', Equal: 'PLUS', BracketLeft: 'OPEN_BRACKET', BracketRight: 'CLOSED_BRACKET', Semicolon: 'SEMICOLON', Quote: 'QUOTES', Comma: 'COMMA', Period: 'PERIOD', Slash: 'FORWARD_SLASH', Backslash: 'BACK_SLASH' };
  return m[c] ?? null;
}
/** How a key name is shown to the player. */
export function keyLabel(k: string): string {
  const i = NUM.indexOf(k); if (i >= 0) return String(i);
  const m: Record<string, string> = { BACKTICK: '`', SHIFT: 'Shift', CTRL: 'Ctrl', ALT: 'Alt', SPACE: 'Space', TAB: 'Tab', CAPS_LOCK: 'Caps', ENTER: 'Enter', BACKSPACE: 'Backspace', MINUS: '-', PLUS: '=',
    OPEN_BRACKET: '[', CLOSED_BRACKET: ']', SEMICOLON: ';', QUOTES: "'", COMMA: ',', PERIOD: '.', FORWARD_SLASH: '/', BACK_SLASH: '\\', UP: '↑', DOWN: '↓', LEFT: '←', RIGHT: '→' };
  return m[k] ?? (k.startsWith('NUMPAD_') ? 'Num ' + NUM.indexOf(k.slice(7)) : k);
}

// ---------------------------------------------------------------- page-wide (UI scale, colour-blind palettes)
const CB: Record<ColorBlind, [string, string]> = { off: ['#E0483E', '#9CC48A'], protan: ['#D9A441', '#5FA8D3'], deutan: ['#D9A441', '#5FA8D3'], tritan: ['#E0483E', '#3FB8A8'] };
export function applyPage() {
  if (typeof document === 'undefined') return;
  const r = document.documentElement.style, [dng, ok] = CB[settings.colorBlind] ?? CB.off;
  r.setProperty('--dng', dng); r.setProperty('--ok', ok);
  r.setProperty('--ui-scale', String(settings.uiScale));   // used by the HUD, Hub and in-raid menus (not the crosshair or sound cues, which sit at screen positions)
}
applyPage();
