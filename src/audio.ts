// Music: one track at a time with crossfades. Sound effects are synthesized (no files yet).
import { settings } from './settings';

const BASE = import.meta.env.BASE_URL + 'assets/audio/';
export const MENU_TRACKS = ['midnight-dreams', 'mental-vortex', 'something-s-wrong', 'arvostus', 'fredelig-sinn', 'the-veil-of-night',
  'eilen', 'quiet', 'white', 'time-whistle', 'feet-of-air'].map((n) => `menu/${n}.mp3`);
export const EXPLORE_TRACKS = ['explore-low-fog.mp3'];

let current: HTMLAudioElement | null = null;
let playlist: string[] = [];
let channelVol = 1;

function fadeTo(a: HTMLAudioElement, target: number, ms: number, done?: () => void) {
  const start = a.volume, t0 = performance.now();
  const step = (t: number) => {
    const k = Math.min(1, (t - t0) / ms);
    a.volume = Math.max(0, Math.min(1, start + (target - start) * k));
    if (k < 1) requestAnimationFrame(step); else done?.();
  };
  requestAnimationFrame(step);
}

/** Play one file (or a shuffled playlist that keeps going). Returns the element so callers can sync to it. */
export function playMusic(files: string | string[], opts: { loop?: boolean; volume?: number; fade?: number } = {}): HTMLAudioElement {
  stopMusic(opts.fade ?? 1200);
  playlist = Array.isArray(files) ? [...files].sort(() => Math.random() - 0.5) : [files];
  channelVol = opts.volume ?? 1;
  const next = () => {
    const f = playlist.shift(); if (!f) return;
    if (Array.isArray(files)) playlist.push(f);
    const a = new Audio(BASE + f);
    a.loop = !!opts.loop && !Array.isArray(files);
    a.volume = 0;
    a.addEventListener('ended', () => { if (current === a) next(); });
    current = a;
    a.play().then(() => fadeTo(a, channelVol * settings.music, opts.fade ?? 1200)).catch(() => {});
  };
  next();
  return current!;
}

export function stopMusic(ms = 1200) {
  const a = current; current = null;
  if (a) fadeTo(a, 0, ms, () => a.pause());
}

export function setMusicVolume() { if (current) current.volume = channelVol * settings.music; }

// ---- tiny synthesized SFX
let ctx: AudioContext | null = null;
function ac() { return (ctx ??= new AudioContext()); }
function noise(dur: number) {
  const c = ac(), b = c.createBuffer(1, c.sampleRate * dur, c.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = c.createBufferSource(); s.buffer = b; return s;
}
export function sfxShot(distance = 0, suppressed = true) {
  const c = ac(), s = noise(0.35), f = c.createBiquadFilter(), g = c.createGain();
  f.type = 'lowpass'; f.frequency.value = (suppressed ? 1800 : 5200) / (1 + distance / 30);
  const v = (suppressed ? 0.35 : 0.9) * settings.sfx / (1 + distance / 15);
  g.gain.setValueAtTime(v, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + (suppressed ? 0.18 : 0.33));
  s.connect(f).connect(g).connect(c.destination); s.start();
}
export function sfxClick() {
  const c = ac(), o = c.createOscillator(), g = c.createGain();
  o.frequency.value = 900; g.gain.setValueAtTime(0.08 * settings.sfx, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.05);
  o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + 0.06);
}
export function sfxReload() { sfxClick(); setTimeout(sfxClick, 420); setTimeout(sfxClick, 900); }
