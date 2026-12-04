import { lookOf } from '../data/weapons';
// In-raid HUD v2 (approved): compass, clock + Heat, location callout, Squad-style weapon block,
// Ready-or-Not-style body status. Plain text on the world, no boxes. H hides it.
import { el } from './fx';

export type Zone = 'head' | 'thorax' | 'stomach' | 'rarm' | 'larm' | 'rleg' | 'lleg';
export type ZoneState = 'ok' | 'hurt' | 'crit' | 'black';
export const ZONES: [Zone, string][] = [
  ['head', '<ellipse cx="37" cy="11" rx="8" ry="9.5"/>'], ['thorax', '<path d="M25 24 Q37 21 49 24 L48 47 L26 47 Z"/>'],
  ['stomach', '<path d="M26 49 L48 49 L47 64 L27 64 Z"/>'], ['rarm', '<path d="M22 25 L16 28 L12 62 L17 63 L22 36 Z"/>'],
  ['larm', '<path d="M52 25 L58 28 L62 62 L57 63 L52 36 Z"/>'], ['rleg', '<path d="M27 66 L36 66 L35 116 L28 116 Z"/>'],
  ['lleg', '<path d="M38 66 L47 66 L46 116 L39 116 Z"/>']];
export const COL: Record<ZoneState, [string, string]> = { ok: ['rgba(236,234,228,0.16)', 'rgba(236,234,228,0.55)'], hurt: ['rgba(232,119,46,0.75)', '#E8772E'],
  crit: ['rgba(224,72,62,0.85)', '#E0483E'], black: ['rgba(10,10,10,0.85)', '#E0483E'] };

function magSvg(fills: { f: number; est: boolean }[], cur: number) {
  return fills.map((m, i) => {
    const h = Math.round(30 * m.f), y = 34 - h, top = m.est && m.f > 0 ? `<line x1="2" y1="${y}" x2="12" y2="${y}" stroke="#ECEAE4" stroke-dasharray="2 2"/>` : '';
    return `<svg width="14" height="36" viewBox="0 0 14 36" aria-hidden="true"><path d="M2 4 L12 4 L13 34 L1 34 Z" fill="none" stroke="${i === cur ? '#E8772E' : 'rgba(236,234,228,0.5)'}" stroke-width="${i === cur ? 1.8 : 1.2}"/>
      <rect x="2.5" y="${y}" width="9.5" height="${h}" fill="rgba(236,234,228,${m.est ? 0.45 : 0.85})"/>${top}</svg>`;
  }).join('');
}

export class Hud {
  root: HTMLDivElement; private q = (s: string) => this.root.querySelector(s) as HTMLElement;
  private locTimer = 0; private lastLoc = '';
  constructor(parent: HTMLElement) {
    this.root = el('div', 'hud');
    let strip = '';
    for (let d = -360; d <= 720; d += 15) {
      const n = ((d % 360) + 360) % 360, lab = ({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' } as Record<number, string>)[n];
      strip += lab ? `<span class="c" style="left:${d * 4}px">${lab}</span>` : n % 45 === 0 ? `<span style="left:${d * 4}px">${n}</span>` : `<i style="left:${d * 4}px"></i>`;
    }
    this.root.innerHTML = `
      <div class="compass"><div class="strip">${strip}</div><b class="cpin"></b></div><div class="heading"></div><div class="cpinlab"></div>
      <div class="hitarc"></div><div class="exlist"></div><div class="tipbox"></div>
      <div class="tr"><div class="clock">25:00</div><div class="heat">HEAT <span class="ticks"></span></div>
        <div class="loc"><b></b><span></span></div></div>
      <div class="obj"><small></small><b></b><div class="bar"><i></i></div></div>
      <div class="body"><svg class="fig" width="70" height="111" viewBox="0 0 74 118" aria-label="Body status"></svg>
        <div class="info"><div class="bloodline"><span>BLOOD</span><b>100%</b><i><u style="width:100%"></u></i></div><div class="status"></div><div class="stance"></div><div class="sense"><span>NOISE<i><u class="nz"></u></i></span><span>SEEN<i><u class="vz"></u></i></span></div><div class="stam"><i style="width:100%"></i></div><div class="meds"></div></div></div>
      <div class="wpn"><img class="sil" src="${import.meta.env.BASE_URL}assets/img/hud_hx4.png" alt="">
        <div class="name"><span class="gname">HX-4 CARBINE</span> <span class="mode"></span></div><div class="mags"></div>
        <div class="round"></div><div class="nades"></div></div>
      <div class="hit"></div>
      <div class="help">WASD move · Shift run · C crouch · Z prone · Q/E lean · Right-click aim · Click fire · X fire mode · R reload · T check mag · F doors, stairs, loot · L light · 1/2 weapons · 4 bandage · 7 painkillers · Tab inventory · M map · G grenade (hold to aim) · B grenade type · V melee · Space clamber · N night vision · K laser · Alt quiet walk · H hide HUD · Esc pause</div>`;
    parent.append(this.root);
    setTimeout(() => { const h = this.q('.help'); if (h) h.style.opacity = '0'; }, 12000);
  }
  heading(deg: number) {
    const d = ((deg % 360) + 360) % 360;
    (this.q('.strip')).style.transform = `translateX(${210 - d * 4}px)`;
    this.q('.heading').textContent = String(Math.round(d)).padStart(3, '0');
  }
  clock(sec: number) { const s = Math.max(0, sec); this.q('.clock').textContent = `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`; this.q('.clock').style.color = s < 120 ? '#E0483E' : ''; }
  heat(n: number) { this.q('.ticks').innerHTML = [0, 1, 2, 3, 4].map((i) => `<i class="${i < n ? 'on' : ''}"></i>`).join(''); }
  location(name: string | null, area: string) {
    const key = (name || '') + area; if (key === this.lastLoc) return; this.lastLoc = key;
    const l = this.q('.loc'); l.querySelector('b')!.textContent = name || ''; l.querySelector('span')!.textContent = area;
    l.classList.add('on'); clearTimeout(this.locTimer); this.locTimer = window.setTimeout(() => l.classList.remove('on'), 4000);
  }
  weapon(id: string, name: string, modes: string[], mode: string, mags: { f: number; est: boolean }[], cur: number, note = '', shells?: number) {
    id = lookOf(id); const sil = this.q('.sil') as HTMLImageElement, src = `${import.meta.env.BASE_URL}assets/img/hud_${id}.png`;
    if (!sil.src.endsWith(`hud_${id}.png`)) sil.src = src;
    this.q('.gname').textContent = name;
    this.q('.mode').innerHTML = modes.map((m) => (m === mode ? `<b>${m}</b>` : m)).join(' ');
    this.q('.mags').innerHTML = shells !== undefined
      ? `<span class="round" style="color:var(--txt)">${'▮'.repeat(Math.max(0, Math.round(mags[0].f * 6)))}<span style="opacity:.3">${'▮'.repeat(6 - Math.max(0, Math.round(mags[0].f * 6)))}</span></span><span class="round">+${shells}</span>`
      : magSvg(mags, cur) + `<span class="round">${mags.length}</span>`;
    this.q('.round').textContent = note;
  }
  body(z: Partial<Record<Zone, ZoneState>>, status: [string, string][]) {
    (this.q('.fig')).innerHTML = ZONES.map(([k, s]) => s.replace('/>', ` fill="${COL[z[k] || 'ok'][0]}" stroke="${COL[z[k] || 'ok'][1]}" stroke-width="1.2"/>`)).join('');
    this.q('.status').innerHTML = status.map(([t, c]) => `<div style="color:${c}">${t}</div>`).join('');
  }
  stance(s: 'STAND' | 'CROUCH' | 'PRONE') { this.q('.stance').innerHTML = ['STAND', 'CROUCH', 'PRONE'].map((x) => (x === s ? `<b>${x}</b>` : x)).join(' '); }
  /** Meds row: key, name, count; the one in use shows a progress line. */
  meds(items: { key: string; name: string; n: number }[], using: { key: string; k: number } | null) {
    this.q('.meds').innerHTML = items.map((m) => `<span class="${m.n ? '' : 'out'} ${using?.key === m.key ? 'use' : ''}"><b>${m.key}</b> ${m.name} ${m.n}${using?.key === m.key ? `<i style="width:${Math.round(using.k * 100)}%"></i>` : ''}</span>`).join('');
  }
  nades(items: { name: string; n: number; sel: boolean }[]) {
    this.q('.nades').innerHTML = items.map((g) => `<span class="${g.sel ? 'sel' : ''} ${g.n ? '' : 'out'}">${g.name} ${g.n}</span>`).join('');
  }
  /** Blood left (0..100 %). Orange under half, red under a quarter. */
  blood(pct: number) {
    const c = pct < 25 ? '#E0483E' : pct < 50 ? '#E8772E' : '#ECEAE4', b = this.q('.bloodline b'), u = this.q('.bloodline u');
    b.textContent = `${Math.ceil(pct)}%`; b.style.color = c; u.style.width = `${pct}%`; u.style.background = c;
  }
  stamina(k: number) { (this.q('.stam i')).style.width = `${Math.round(k * 100)}%`; }
  objective(on: boolean, label = '', big = '', k = 0) {
    const o = this.q('.obj'); o.classList.toggle('on', on);
    if (on) { o.querySelector('small')!.textContent = label; o.querySelector('b')!.textContent = big; (o.querySelector('.bar i') as HTMLElement).style.width = `${Math.round(k * 100)}%`; }
  }
  /** 0.6.5: how loud you are and how easy you are to see (0..1). */
  sense(noise: number, seen: number) {
    const c = (v: number) => (v > 0.7 ? '#E0483E' : v > 0.4 ? '#E8772E' : '#ECEAE4');
    const n = this.q('.nz'), v = this.q('.vz'); n.style.width = `${Math.round(noise * 100)}%`; n.style.background = c(noise); v.style.width = `${Math.round(seen * 100)}%`; v.style.background = c(seen);
  }
  /** A red arc at the screen edge, pointing to where the shot came from (screen angle, radians). */
  hitFrom(a: number) { const h = this.q('.hitarc'); h.style.transform = `translate(-50%, -50%) rotate(${a}rad)`; h.classList.remove('on'); void h.offsetWidth; h.classList.add('on'); }
  /** The extract pinned on the map, as a marker on the compass (rel = degrees from where you face; null = none). */
  pin(rel: number | null, label = '', dist = 0) {
    const p = this.q('.cpin'), l = this.q('.cpinlab'); const on = rel !== null && Math.abs(rel) < 52;
    p.style.display = on ? 'block' : 'none'; l.style.display = rel !== null ? 'block' : 'none';
    if (on) p.style.left = `${210 + rel! * 4}px`;
    if (rel !== null) l.textContent = `${label} · ${Math.round(dist)} m ${on ? '' : rel! > 0 ? '▶' : '◀'}`;
  }
  /** The extracts and what each needs, for the first moments of a raid. */
  extracts(rows: [string, string, string][]) {
    const e = this.q('.exlist'); e.innerHTML = `<h4>EXTRACTS</h4>${rows.map(([n, k, r]) => `<div><b>${n}</b><span>${k}</span><em>${r}</em></div>`).join('')}`;
    e.classList.add('on'); setTimeout(() => e.classList.remove('on'), 14000);
  }
  /** One-time tips for the first raid. */
  tip(t: string) { const b = this.q('.tipbox'); b.textContent = t; b.classList.toggle('on', !!t); }
  hit() { const h = this.q('.hit'); h.classList.add('on'); setTimeout(() => h.classList.remove('on'), 260); }
  toggle() { this.root.classList.toggle('hidden'); }
  destroy() { this.root.remove(); }
}
