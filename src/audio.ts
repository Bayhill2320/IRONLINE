// Music: one track at a time with crossfades. Sound effects are synthesized (no files yet).
import { onSettings, settings } from './settings';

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
    a.play().then(() => fadeTo(a, channelVol * settings.music * settings.master, opts.fade ?? 1200)).catch(() => {});
  };
  next();
  return current!;
}

export function stopMusic(ms = 1200) {
  const a = current; current = null;
  if (a) fadeTo(a, 0, ms, () => a.pause());
}

export function setMusicVolume() { if (current) current.volume = channelVol * settings.music * settings.master; if (master) master.gain.value = settings.sfx * settings.master; }

// ---- synthesized sound effects (placeholders until recorded/designed sounds exist)
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
function ac() {
  if (!ctx) { ctx = new AudioContext(); master = ctx.createGain(); master.connect(ctx.destination); }
  master!.gain.value = settings.sfx * settings.master;
  return ctx;
}
const out = () => (ac(), master!);
const noiseBuf: Record<number, AudioBuffer> = {};
function noise(dur: number) {
  const c = ac(), key = Math.round(dur * 100);
  if (!noiseBuf[key]) { const b = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; noiseBuf[key] = b; }
  const s = c.createBufferSource(); s.buffer = noiseBuf[key]; return s;
}
function env(g: GainNode, t0: number, peak: number, attack: number, decay: number) {
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
}
function chain(pan: number, vol: number) {
  const c = ac(), p = c.createStereoPanner(), g = c.createGain(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.gain.value = vol; g.connect(p).connect(out()); return g;
}
function burst(dest: AudioNode, t0: number, dur: number, type: BiquadFilterType, freq: number, peak: number, attack = 0.002, q = 0.7) {
  const c = ac(), n = noise(dur + attack + 0.05), f = c.createBiquadFilter(), g = c.createGain();
  f.type = type; f.frequency.value = freq; f.Q.value = q; env(g, t0, peak, attack, dur); n.connect(f).connect(g).connect(dest); n.start(t0); n.stop(t0 + dur + attack + 0.05);
}
function tone(dest: AudioNode, t0: number, f0: number, f1: number, dur: number, peak: number, type: OscillatorType = 'sine') {
  const c = ac(), o = c.createOscillator(), g = c.createGain(); o.type = type;
  o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur); env(g, t0, peak, 0.003, dur);
  o.connect(g).connect(dest); o.start(t0); o.stop(t0 + dur + 0.05);
}

/** A gunshot. `power` ~ calibre (0.5 pistol … 1.4 rifle), distance in metres, pan -1..1. */
export function sfxGun(o: { power: number; suppressed: boolean; distance?: number; pan?: number; shotgun?: boolean }) {
  const c = ac(), t = c.currentTime, dist = o.distance ?? 0, near = 1 / (1 + dist / 18);
  const d = chain(o.pan ?? 0, near);
  const bright = Math.max(500, 9000 / (1 + dist / 25));
  if (o.suppressed) {
    burst(d, t, 0.09, 'lowpass', 1400 * o.power, 0.5);                       // "phut"
    tone(d, t, 140, 50, 0.08, 0.5);
    burst(d, t + 0.012, 0.03, 'bandpass', 3200, 0.18, 0.001, 4);              // action cycling
  } else {
    burst(d, t, 0.025, 'highpass', 2500, 0.9 * o.power, 0.001);               // supersonic crack
    burst(d, t, 0.16 * o.power, 'lowpass', bright * 0.4, 1.0, 0.002);         // muzzle blast
    tone(d, t, 110 * (o.shotgun ? 0.7 : 1), 38, 0.22 * o.power, 0.9);       // chest thump
    burst(d, t + 0.07 + dist / 340, 0.7 + 0.3 * o.power, 'lowpass', 700, 0.22 * o.power, 0.03);   // echo off the town
  }
}
export function sfxStep(surface: string, run: boolean, distance = 0, pan = 0) {
  const c = ac(), t = c.currentTime, d = chain(pan, (run ? 0.5 : 0.28) / (1 + distance / 6));
  tone(d, t, run ? 85 : 70, 40, run ? 0.12 : 0.08, run ? 0.9 : 0.6);     // body weight
  const tex = { tile: ['highpass', 2200, 0.05], concrete: ['bandpass', 1500, 0.06], asphalt: ['bandpass', 900, 0.07], grass: ['lowpass', 1200, 0.1], gravel: ['bandpass', 2600, 0.11], wood: ['lowpass', 700, 0.07], mud: ['lowpass', 450, 0.12], carpet: ['lowpass', 380, 0.05], water: ['bandpass', 700, 0.22] }[surface] ?? ['bandpass', 1200, 0.06];
  burst(d, t + 0.005, tex[2] as number, tex[0] as BiquadFilterType, tex[1] as number, run ? 0.5 : 0.3, 0.004);
  if (run) burst(d, t + 0.02, 0.05, 'bandpass', 2600, 0.1, 0.003, 3);   // kit rattle
}
export function sfxImpact(m: string, distance = 0) {
  const c = ac(), t = c.currentTime, d = chain(0, 0.5 / (1 + distance / 15));
  if (m === 'brick') { burst(d, t, 0.06, 'bandpass', 2000, 0.5, 0.001, 2); }
  else if (m === 'car') { tone(d, t, 900, 500, 0.12, 0.25, 'triangle'); burst(d, t, 0.05, 'highpass', 3000, 0.3); }
  else if (m === 'ricochet') { tone(d, t, 2600, 900, 0.32, 0.22, 'sine'); burst(d, t, 0.04, 'highpass', 3500, 0.35); }   // the whine of a glancing round
  else if (m === 'wood' || m === 'door') { burst(d, t, 0.08, 'lowpass', 900, 0.6); }
  else burst(d, t, 0.05, 'bandpass', 1200, 0.3);
}
export function sfxGlass(distance = 0) {
  const c = ac(), t = c.currentTime, d = chain(0, 0.7 / (1 + distance / 15));
  for (let i = 0; i < 9; i++) { const tt = t + Math.random() * 0.35; tone(d, tt, 2500 + Math.random() * 4000, 1800, 0.08 + Math.random() * 0.15, 0.15, 'triangle'); }
  burst(d, t, 0.25, 'highpass', 3500, 0.5);
}
export function sfxPlate(distance = 0) {
  const c = ac(), t = c.currentTime, d = chain(0, 0.8 / (1 + distance / 30));
  tone(d, t, 1250, 1180, 0.9, 0.35, 'triangle'); tone(d, t, 2480, 2400, 0.5, 0.12, 'sine');
}
export function sfxFlesh() { const c = ac(), t = c.currentTime; burst(chain(0, 0.5), t, 0.08, 'lowpass', 600, 0.7); }
export function sfxDoor(open: boolean) {
  const c = ac(), t = c.currentTime, d = chain(0, 0.5);
  tone(d, t, open ? 300 : 180, open ? 420 : 120, 0.25, 0.08, 'sawtooth'); if (!open) burst(d, t + 0.18, 0.08, 'lowpass', 400, 0.8);
}
export function sfxHeartbeat(k: number) {
  const c = ac(), t = c.currentTime, d = chain(0, 0.45 * k);
  tone(d, t, 60, 40, 0.12, 1); tone(d, t + 0.28, 55, 38, 0.14, 0.8);
}
export function sfxClick() { const c = ac(), t = c.currentTime; burst(chain(0, 0.4), t, 0.02, 'bandpass', 2600, 0.5, 0.001, 3); }
export function sfxReload(kind: 'mag' | 'shell' | 'mode' = 'mag') {
  const c = ac(), t = c.currentTime, d = chain(0, 0.4);
  if (kind === 'shell') { burst(d, t, 0.04, 'bandpass', 1800, 0.5, 0.002, 2); burst(d, t + 0.12, 0.05, 'lowpass', 700, 0.5); return; }
  if (kind === 'mode') { burst(d, t, 0.02, 'bandpass', 3000, 0.5, 0.001, 4); return; }
  burst(d, t, 0.05, 'bandpass', 1500, 0.5); burst(d, t + 0.5, 0.06, 'lowpass', 800, 0.6); burst(d, t + 0.9, 0.03, 'bandpass', 2800, 0.6, 0.001, 3);
}
export function sfxShot(distance = 0, suppressed = true) { sfxGun({ power: 1, suppressed, distance }); }

/** Frag going off: crack, deep boom, debris patter; muffled and later with distance. */
export function sfxBoom(distance = 0, pan = 0) {
  const c = ac(), t = c.currentTime + distance / 340, d = chain(pan, 1.2 / (1 + distance / 22));
  burst(d, t, 0.05, 'highpass', 1800, 0.9 / (1 + distance / 30), 0.001);
  burst(d, t, 0.9, 'lowpass', 500, 1.0, 0.004); tone(d, t, 70, 28, 0.9, 1.0);
  burst(d, t + 0.25, 1.6, 'lowpass', 380, 0.25, 0.08);                          // rolling echo
  for (let i = 0; i < 14; i++) burst(d, t + 0.3 + Math.random() * 0.9, 0.02, 'bandpass', 2400 + Math.random() * 2000, 0.06, 0.001, 3);
}
/** Flashbang: a sharp bang; if it got you, a long ringing tone. */
export function sfxFlash(distance = 0, ring = 0) {
  const c = ac(), t = c.currentTime, d = chain(0, 1.0 / (1 + distance / 18));
  burst(d, t, 0.12, 'highpass', 1200, 1.0, 0.001); tone(d, t, 120, 40, 0.3, 0.8);
  if (ring > 0) tone(chain(0, 0.12 * ring), t + 0.05, 3400, 3300, 3.5 * ring + 0.5, 1);
}
export function sfxPin() { const c = ac(), t = c.currentTime, d = chain(0, 0.4); tone(d, t, 2600, 2400, 0.05, 0.3, 'triangle'); burst(d, t + 0.06, 0.03, 'bandpass', 3200, 0.3, 0.001, 5); }
export function sfxToss(distance = 0, pan = 0) { const c = ac(), t = c.currentTime, d = chain(pan, 0.4 / (1 + distance / 10)); burst(d, t, 0.15, 'bandpass', 900, 0.4, 0.02); }
export function sfxClunk(distance = 0, pan = 0) { const c = ac(), t = c.currentTime, d = chain(pan, 0.5 / (1 + distance / 10)); tone(d, t, 900, 700, 0.06, 0.25, 'triangle'); burst(d, t, 0.03, 'bandpass', 1600, 0.3); }
export function sfxHiss(distance = 0) { const c = ac(), t = c.currentTime, d = chain(0, 0.4 / (1 + distance / 15)); burst(d, t, 2.5, 'highpass', 3000, 0.25, 0.3); }
export function sfxMed(kind: 'rip' | 'done') {
  const c = ac(), t = c.currentTime, d = chain(0, 0.4);
  if (kind === 'rip') { for (let i = 0; i < 3; i++) burst(d, t + i * 0.12, 0.08, 'bandpass', 2000 + i * 300, 0.35, 0.005, 2); }
  else burst(d, t, 0.06, 'lowpass', 900, 0.4);
}

/** Pushing through brush: a dry leafy rustle. */
export function sfxRustle(run: boolean, distance = 0, pan = 0) {
  const c = ac(), t = c.currentTime, d = chain(pan, (run ? 0.45 : 0.28) / (1 + distance / 6));
  burst(d, t, run ? 0.22 : 0.16, 'bandpass', 3200, 0.5, 0.02, 3); burst(d, t + 0.05, 0.12, 'highpass', 5000, 0.25, 0.02);
}
/** Birds bursting out of cover: wing claps and a couple of calls. */
export function sfxFlush(distance = 0, pan = 0) {
  const c = ac(), t = c.currentTime, d = chain(pan, 0.45 / (1 + distance / 20));
  for (let i = 0; i < 9; i++) burst(d, t + i * 0.045 + Math.random() * 0.02, 0.03, 'bandpass', 900 + Math.random() * 600, 0.6, 0.002);
  tone(d, t + 0.1, 1400, 900, 0.18, 0.15, 'sawtooth'); tone(d, t + 0.35, 1300, 850, 0.16, 0.12, 'sawtooth');
}

/** A stray dog barking (two or three yaps). */
export function sfxBark(distance = 0, pan = 0) {
  const c = ac(), t = c.currentTime, d = chain(pan, 0.4 / (1 + distance / 15));
  for (let i = 0; i < 2 + Math.floor(Math.random() * 2); i++) { tone(d, t + i * 0.22, 520, 300, 0.1, 0.5, 'sawtooth'); burst(d, t + i * 0.22, 0.06, 'bandpass', 900, 0.4, 0.004); }
}
/** Geese honking as they lift off. */
export function sfxHonk(distance = 0, pan = 0) {
  const c = ac(), t = c.currentTime, d = chain(pan, 0.35 / (1 + distance / 25));
  for (let i = 0; i < 4; i++) tone(d, t + i * 0.18 + Math.random() * 0.05, 420, 380, 0.14, 0.3, 'square');
}
onSettings(() => setMusicVolume());
