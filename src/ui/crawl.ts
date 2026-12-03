// @ts-nocheck
// Opening crawl (approved v4): runs on "Cathedral Sub-Zero", ends as the IRONLINE logo is due (171.4 s).
// Ported from the review page; hold Esc to skip.
import { playMusic } from '../audio';

const CSS = `#stage{position:absolute;left:50%;top:50%;margin:-450px 0 0 -800px;width:1600px;height:900px;background:#000;overflow:hidden;transform-origin:center center;flex:none}
canvas#fx{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.paper{position:absolute;opacity:0;will-change:opacity,transform;filter:brightness(.72) sepia(.15)}
.txt{position:absolute;left:200px;right:200px;top:610px;display:flex;flex-direction:column;align-items:center;gap:4px;text-align:center;opacity:0}
.ln{font-family:'EB Garamond',Georgia,serif;font-weight:400;font-size:40px;line-height:1.3;color:var(--bone);text-wrap:balance;max-width:1200px}
.sub{opacity:0;transition:opacity .9s}
.subs{display:flex;flex-wrap:wrap;justify-content:center;gap:0 18px}
.sub.on{opacity:1}
#stamp{position:absolute;left:64px;bottom:52px;font-family:'EB Garamond',Georgia,serif;font-size:20px;font-style:italic;color:rgba(214,208,196,.42)}
#vig{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 48%,rgba(0,0,0,0) 35%,rgba(0,0,0,.9) 100%);pointer-events:none}
#flash{position:absolute;inset:0;background:#fff;opacity:0;pointer-events:none}
#grain{position:absolute;inset:-30px;opacity:.07;pointer-events:none;animation:gr .35s steps(3) infinite}
@keyframes gr{0%{transform:translate(0,0)}33%{transform:translate(-9px,6px)}66%{transform:translate(7px,-5px)}}
`;
const STAGE = `
  <div id="papers"></div>
  <canvas id="fx" width="1600" height="900"></canvas>
  <div id="texts"></div>
  <div id="stamp"></div>
  <svg id="grain" width="1660" height="960" aria-hidden="true"><filter id="gn"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1.2 -.3"/></filter><rect width="1660" height="960" filter="url(#gn)"/></svg>
  <div id="vig"></div><div id="flash"></div>
<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
  <filter id="pt"><feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="3" seed="7"/><feColorMatrix values="0 0 0 0 .79 0 0 0 0 .74 0 0 0 0 .62 0 0 0 0 1"/><feComposite in2="SourceGraphic" operator="in"/><feBlend in="SourceGraphic" mode="multiply"/></filter>
  <filter id="ink"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="1" seed="2"/><feDisplacementMap in="SourceGraphic" scale="1.6"/></filter>
</defs></svg>`;

export function crawl(root: HTMLElement): Promise<{ skipped: boolean }> {
  return new Promise((resolve) => {
    const host = document.createElement('div'); host.className = 'screen crawl';
    host.innerHTML = `<style>${CSS}</style><div id="stage">${STAGE}</div>`;
    root.append(host);
// ------------------------------------------------------------------ script (times in seconds, locked to the track's 12 s phrases)
const CARDS = [
 {a:3,    b:11,    l:['In the autumn before the war, the Pacific Fleet', 'was sent west to a crisis in the Taiwan Strait.']},
 {a:13,   b:22.5,  l:['It was still there in February.']},
 {a:25,   b:35,    l:['On the night of February 14, the West Coast power grid failed.', 'By morning, Chinese forces were in the ports.']},
 {a:37,   b:47,    l:[], subs:[[38,'Seattle.'],[39.5,'Tacoma.'],[41,'Portland.'],[42.5,'Oakland.'],[44,'Long Beach.']]},
 {a:49,   b:59,    l:['Russian units followed from Alaska under a joint command.', 'It called itself the Northern Coalition.']},
 {a:61,   b:71,    l:['Beijing and Moscow described it as a limited operation', 'and offered terms.']},
 {a:73,   b:83,    l:['The terms were refused.', 'Civilians were ordered east of the mountains.']},
 {a:85,   b:95,    l:['Those who remained established a defensive line', 'along the Cascades and the Sierra Nevada.']},
 {a:97,   b:107,   l:['The line held through the first winter.'], subs:[[101,'It has held every winter since.']]},
 {a:109,  b:120.6, l:['It was designated the Iron Line.']},
 {a:123.2,b:130.6, l:['Seven years have passed.']},
 {a:132,  b:137.4, l:['The line has not moved.', 'No treaty has been signed.']},
 {a:138,  b:143.4, l:['Coalition units remain on the coast,', 'cut off from resupply.']},
 {a:144,  b:149.4, l:['Militias, private contractors and the displaced', 'hold what is left.']},
 {a:150,  b:155.4, l:['The towns between them are largely intact.']},
 {a:156,  b:161.4, l:['They are also largely empty.']},
 {a:162,  b:167.4, l:['Recovery operations continue.']},
 {a:168.2,b:171.6, l:['Losses are expected.']},
];
const STAMPS = [[0,''],[3,'Year −1, autumn'],[25,'Year 0, February 14'],[49,'Year 0, February'],[73,'Year 0, March'],[85,'Year 0–1, winter'],[109,'Year 1'],[121.5,''],[123.2,'Year 7'],[168,'']];
const LOGO_AT = 171.4, PRESS_AT = 177.5, DROP = 121.5;

// ------------------------------------------------------------------ paper maps
const P = (lon, lat, w, h) => [((lon + 126) / 11) * w, ((49.6 - lat) / 17.6) * h];
const COAST = [[-124.7,48.4],[-124.6,47.9],[-124.1,46.9],[-124.0,46.2],[-123.9,45.5],[-124.0,44.6],[-124.2,43.6],[-124.4,42.8],[-124.2,41.8],[-124.1,41.0],[-124.4,40.4],[-123.8,39.4],[-123.4,38.6],[-123.0,38.0],[-122.5,37.8],[-122.5,37.2],[-121.9,36.6],[-121.6,36.0],[-121.0,35.4],[-120.6,34.6],[-119.7,34.4],[-118.8,34.0],[-118.4,33.8],[-118.2,33.75],[-117.6,33.4],[-117.2,32.8],[-117.1,32.5]];
const PUGET = [[-123.2,48.2],[-122.7,48.2],[-122.4,47.9],[-122.4,47.6],[-122.5,47.25],[-122.9,47.1]];
const BAY = [[-122.5,37.8],[-122.3,37.85],[-122.15,37.6],[-122.35,37.5],[-122.45,37.7]];
const PORTS = [['SEATTLE',-122.33,47.6,38],['TACOMA',-122.44,47.25,39.5],['PORTLAND',-122.68,45.52,41],['OAKLAND',-122.27,37.8,42.5],['LONG BEACH',-118.19,33.77,44]];
const LINE = [[-121.3,49.0],[-121.5,47.6],[-121.7,46.6],[-121.8,45.6],[-121.9,44.4],[-122.0,43.2],[-121.6,42.0],[-121.2,40.8],[-120.4,39.6],[-119.6,38.4],[-118.8,37.2],[-118.2,36.0],[-117.6,34.8],[-116.8,33.6]];
const path = (pts, w, h) => pts.map((p, i) => (i ? 'L' : 'M') + P(p[0], p[1], w, h).map(v => v.toFixed(1)).join(' ')).join('');
function torn(w, h, seed) {
  let r = seed, rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280, pts = [];
  for (let x = 0; x <= w; x += 14) pts.push([x, rnd() * 6]);
  for (let y = 0; y <= h; y += 14) pts.push([w - rnd() * 6, y]);
  for (let x = w; x >= 0; x -= 14) pts.push([x, h - rnd() * 7]);
  for (let y = h; y >= 0; y -= 14) pts.push([rnd() * 6, y]);
  return pts.map(p => p.map(v => v.toFixed(1)).join(',')).join(' ');
}
function sheet(w, h, seed, body, extra = '') {
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">
  <polygon points="${torn(w, h, seed)}" fill="#c9bc9f" filter="url(#pt)"/>
  <line x1="${w * .52}" y1="0" x2="${w * .5}" y2="${h}" stroke="rgba(60,48,30,.25)" stroke-width="2"/>
  <line x1="0" y1="${h * .48}" x2="${w}" y2="${h * .5}" stroke="rgba(60,48,30,.18)" stroke-width="2"/>
  ${extra}<g filter="url(#ink)">${body}</g></svg>`;
}
const INK = '#2b241c', RED = '#a0301f';
const W1 = 360, H1 = 560;
const coastMap = (withLine) => {
  const ports = PORTS.map(([n, lo, la, t], i) => { const [x, y] = P(lo, la, W1, H1);
    return `<g class="pt" data-t="${t}" style="opacity:0"><circle cx="${x}" cy="${y}" r="5" fill="${INK}"/><text x="${x + 10}" y="${y + (n === 'TACOMA' ? 17 : n === 'SEATTLE' ? -4 : 5)}" font-family="EB Garamond" font-size="15" fill="${INK}">${n}</text></g>`; }).join('');
  const arrows = withLine ? '' : PORTS.map(([n, lo, la], i) => { const [x, y] = P(lo, la, W1, H1);
    return `<path class="dr" data-a="${30 + i * .6}" data-b="${32.5 + i * .6}" pathLength="1" d="M${x - 120} ${y + 40} Q${x - 60} ${y + 34} ${x - 8} ${y + 4}" fill="none" stroke="${RED}" stroke-width="3" stroke-dasharray="1" stroke-dashoffset="1"/>`; }).join('');
  const teeth = withLine ? LINE.slice(0, -1).map((p, i) => { const [x, y] = P(p[0], p[1], W1, H1), [x2, y2] = P(LINE[i + 1][0], LINE[i + 1][1], W1, H1);
    const mx = (x + x2) / 2, my = (y + y2) / 2; return `<path class="tk" data-t="${98 + i * 1.0}" style="opacity:0" d="M${mx - 6} ${my} l6 -9 l6 9" fill="none" stroke="${RED}" stroke-width="2.5" transform="rotate(${Math.atan2(y2 - y, x2 - x) * 180 / Math.PI - 90} ${mx} ${my})"/>`; }).join('') : '';
  const mtn = withLine ? LINE.map(p => { const [x, y] = P(p[0] + .7, p[1], W1, H1); return `<path d="M${x - 8} ${y + 6} l8 -12 l8 12 M${x + 4} ${y + 6} l6 -8 l6 8" fill="none" stroke="${INK}" stroke-width="1.4" opacity=".7"/>`; }).join('') : '';
  const line = withLine ? `<path class="dr" data-a="98" data-b="111" pathLength="1" d="${path(LINE, W1, H1)}" fill="none" stroke="${RED}" stroke-width="4" stroke-dasharray="1" stroke-dashoffset="1"/>
    <text class="pt" data-t="113" style="opacity:0" x="${P(-120.6, 42.6, W1, H1)[0] + 14}" y="${P(-120.6, 42.6, W1, H1)[1]}" font-family="EB Garamond" font-size="22" fill="${RED}" transform="rotate(-8 ${P(-120.6, 42.6, W1, H1).join(' ')})">IRON LINE</text>` : '';
  return sheet(W1, H1, withLine ? 31 : 11, `
    <path class="dr" data-a="${withLine ? 95.5 : 13}" data-b="${withLine ? 98 : 21}" pathLength="1" d="${path(COAST, W1, H1)}" fill="none" stroke="${INK}" stroke-width="2.2" stroke-dasharray="1" stroke-dashoffset="1"/>
    <path d="${path(PUGET, W1, H1)}" fill="none" stroke="${INK}" stroke-width="1.6"/><path d="${path(BAY, W1, H1)}" fill="none" stroke="${INK}" stroke-width="1.6"/>
    ${mtn}${ports}${arrows}${line}
    <text x="20" y="${H1 - 22}" font-family="EB Garamond" font-size="13" fill="${INK}" opacity=".75">${withLine ? 'SHEET 4 · FORWARD EDGE, WINTER' : 'PACIFIC COAST · PORTS OF ENTRY'}</text>`);
};
const notice = sheet(400, 300, 5, `
  <text x="28" y="52" font-family="EB Garamond" font-size="24" fill="${INK}">NOTICE OF EVACUATION</text>
  <line x1="28" y1="64" x2="372" y2="64" stroke="${INK}" stroke-width="2"/>
  ${['ZONE W-3 · ALL RESIDENTS', 'PROCEED EAST VIA US-26 OR I-84', 'BRING WATER, MEDICINE, PAPERS', 'ONE BAG PER PERSON', 'DO NOT RETURN UNTIL ADVISED'].map((s, i) =>
    `<text class="pt" data-t="${74.5 + i * 1.5}" style="opacity:0" x="28" y="${104 + i * 32}" font-family="EB Garamond" font-size="17" fill="${INK}">${s}</text>`).join('')}
  <circle class="pt" data-t="83" style="opacity:0" cx="320" cy="244" r="30" fill="none" stroke="${RED}" stroke-width="3" stroke-dasharray="4 3"/>`);
const field = sheet(380, 250, 17, `
  <text x="24" y="44" font-family="EB Garamond" font-size="19" fill="${INK}">WHO HOLDS WHAT · YEAR 7</text>
  ${[['138.8', 'PORTS / PASSES', 'COALITION REMNANT'], ['144.6', 'VALLEYS', 'FREE TERRITORIES MILITIA'], ['146.4', 'I-5 CORRIDOR', 'VANTA CONVOYS'], ['148', 'EVERYWHERE', 'DRIFTERS']].map(([t, a, b], i) =>
    `<g class="pt" data-t="${t}" style="opacity:0"><text x="24" y="${88 + i * 40}" font-family="EB Garamond" font-size="15" fill="${INK}">${a}</text><text x="190" y="${88 + i * 40}" font-family="EB Garamond" font-size="15" fill="${INK}">${b}</text></g>`).join('')}`);
const topo = (() => { let rings = '';
  for (let i = 0; i < 7; i++) { let d = ''; const r = 26 + i * 20;
    for (let k = 0; k <= 72; k++) { const t = k / 72 * Math.PI * 2, rr = r * (1 + .13 * Math.sin(3 * t + i * .5) + .06 * Math.sin(5 * t + 1.3));
      d += (k ? 'L' : 'M') + (150 + rr * Math.cos(t) * 1.2).toFixed(1) + ' ' + (150 + rr * Math.sin(t) * .8).toFixed(1); }
    rings += `<path class="dr" data-a="${150.2 + i * .25}" data-b="${151.6 + i * .25}" pathLength="1" d="${d}Z" fill="none" stroke="${INK}" stroke-width="1.5" stroke-dasharray="1" stroke-dashoffset="1"/>`; }
  return sheet(420, 320, 23, `${rings}
    <path d="M330 0 C300 80 340 150 310 230 C295 280 320 300 330 320" fill="none" stroke="${INK}" stroke-width="5" opacity=".6"/>
    <path d="M0 210 L420 196" stroke="${INK}" stroke-width="2" stroke-dasharray="8 4"/>
    <text x="252" y="186" font-family="EB Garamond" font-size="16" fill="${INK}">MARLOW</text>
    <ellipse class="pt" data-t="152.5" style="opacity:0" cx="285" cy="181" rx="48" ry="20" fill="none" stroke="${RED}" stroke-width="3"/>
    <g class="pt" data-t="157.5" style="opacity:0"><path d="M262 198 l10 10 M272 198 l-10 10" stroke="${RED}" stroke-width="3"/><text x="226" y="226" font-family="EB Garamond" font-size="13" fill="${RED}">RAY'S</text></g>
    <text x="20" y="300" font-family="EB Garamond" font-size="13" fill="${INK}" opacity=".75">WILLAMETTE · SHEET 12</text>`); })();
const PAPERS = [
  {a: 12, b: 59.5, x: 1130, y: 40, r: 3, html: coastMap(false)},
  {a: 72.5, b: 95, x: 120, y: 120, r: -4, html: notice},
  {a: 95, b: DROP, x: 1110, y: 30, r: -2, html: coastMap(true), cut: true},
  {a: 137.6, b: 149.6, x: 1100, y: 140, r: 2.5, html: field},
  {a: 149.8, b: 167.6, x: 120, y: 110, r: -3, html: topo},
];
const pw = document.getElementById('papers');
pw.innerHTML = PAPERS.map((p, i) => `<div class="paper" id="p${i}" style="left:${p.x}px;top:${p.y}px">${p.html}</div>`).join('');

// ------------------------------------------------------------------ text cards
const tw = document.getElementById('texts');
tw.innerHTML = CARDS.map((c, i) => `<div class="txt" id="c${i}">${c.l.map(x => `<div class="ln">${x}</div>`).join('')}${c.subs ? `<div class="subs">${c.subs.map(s => `<div class="ln sub" data-t="${s[0]}">${s[1]}</div>`).join('')}</div>` : ''}</div>`).join('');
function fmt(t) { t = Math.max(0, t); return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0'); }

// ------------------------------------------------------------------ particles (ash always, embers in the climax and at the end)
const cv = document.getElementById('fx'), cx = cv.getContext('2d');
const ash = Array.from({length: 140}, () => ({x: Math.random() * 1600, y: Math.random() * 900, s: 1 + Math.random() * 2.4, v: 12 + Math.random() * 26, w: Math.random() * 6.28, r: Math.random() * 6.28}));
const emb = Array.from({length: 70}, () => ({x: Math.random() * 1600, y: 900 + Math.random() * 300, v: 30 + Math.random() * 50, life: Math.random(), dx: (Math.random() - .5) * 30, s: 1 + Math.random() * 2.5}));
function drawFx(t, dt) {
  cx.clearRect(0, 0, 1600, 900);
  const dark = t >= DROP && t < DROP + 1.6;
  const ashAmt = dark ? 0 : t < 24 ? .35 : t < 72 ? .6 : t < DROP ? 1 : t < 160 ? .55 : 1;
  const embAmt = dark ? 0 : t >= 72 && t < DROP ? 1 : t >= 158 ? Math.min(1, (t - 158) / 6) : t >= 24 && t < 72 ? .15 : 0;
  ash.forEach((p, i) => { p.y += p.v * dt; p.x += Math.sin(p.w += dt * .7) * 8 * dt - 6 * dt; p.r += dt;
    if (p.y > 910) { p.y = -10; p.x = Math.random() * 1700; }
    if (i / ash.length < ashAmt) { cx.fillStyle = 'rgba(125,120,112,.55)'; cx.save(); cx.translate(p.x, p.y); cx.rotate(p.r); cx.fillRect(-p.s, -p.s * .4, p.s * 2, p.s * .8); cx.restore(); } });
  emb.forEach((p, i) => { p.y -= p.v * dt; p.x += p.dx * dt; p.life -= dt * .12;
    if (p.life <= 0 || p.y < 200) { p.y = 900 + Math.random() * 60; p.x = 200 + Math.random() * 1200; p.life = .6 + Math.random() * .4; }
    if (i / emb.length < embAmt) { const a = Math.max(0, p.life) * (.6 + .4 * Math.sin(t * 9 + i));
      cx.fillStyle = `rgba(255,${120 + (i % 5) * 12},50,${a})`; cx.shadowColor = 'rgba(255,90,20,.9)'; cx.shadowBlur = 8; cx.fillRect(p.x, p.y, p.s, p.s); cx.shadowBlur = 0; } });
  if (embAmt > 0) { const g = cx.createRadialGradient(800, 1000, 50, 800, 1000, 700); g.addColorStop(0, `rgba(255,90,20,${.16 * embAmt})`); g.addColorStop(1, 'rgba(255,90,20,0)'); cx.fillStyle = g; cx.fillRect(0, 300, 1600, 600); }
}

// ------------------------------------------------------------------ timeline
const fade = (t, a, b, fi = 1.4, fo = 1.2) => t < a || t > b ? 0 : Math.min(1, (t - a) / fi, (b - t) / fo);
const cards = CARDS.map((c, i) => document.getElementById('c' + i));
const papers = PAPERS.map((p, i) => document.getElementById('p' + i));
const stamp = document.getElementById('stamp'), flash = document.getElementById('flash');
function render(t, dt) {
  CARDS.forEach((c, i) => { const o = fade(t, c.a, c.b, 1.6, c.b === 120.6 ? .15 : 1.2); cards[i].style.opacity = o;
    cards[i].querySelectorAll('.sub').forEach(s => s.classList.toggle('on', t >= +s.dataset.t)); });
  PAPERS.forEach((p, i) => { const o = fade(t, p.a, p.b, 2.4, p.cut ? .08 : 2.4) * .55, k = (t - p.a) / (p.b - p.a);
    papers[i].style.opacity = o; papers[i].style.transform = `rotate(${p.r}deg) scale(${(.96 + .05 * Math.max(0, k)).toFixed(4)}) translateY(${(-10 * k).toFixed(1)}px)`; });
  document.querySelectorAll('.paper .dr').forEach(e => { const a = +e.dataset.a, b = +e.dataset.b; e.style.strokeDashoffset = Math.min(1, Math.max(0, 1 - (t - a) / (b - a))); });
  document.querySelectorAll('.paper .pt, .paper .tk').forEach(e => e.style.opacity = t >= +e.dataset.t ? 1 : 0);
  let s = ''; STAMPS.forEach(([a, v]) => { if (t >= a) s = v; }); stamp.textContent = s;
  flash.style.opacity = t >= DROP && t < DROP + .09 ? .55 : 0;
  drawFx(t, dt);
}


    const stageEl = document.getElementById('stage');
    const fit = () => { const k = Math.min(innerWidth / 1600, innerHeight / 900); stageEl.style.transform = `scale(${k})`; };
    fit(); addEventListener('resize', fit);
    const au = playMusic('theme.mp3', { fade: 10 });
    let last = performance.now(), done = false, escT = null, clock = 0;
    const finish = (skipped) => {
      if (done) return; done = true; removeEventListener('resize', fit);
      removeEventListener('keydown', kd); removeEventListener('keyup', ku); host.remove(); resolve({ skipped });
    };
    const kd = (e) => { if (e.key === 'Escape' && !escT) escT = setTimeout(() => finish(true), 900); };
    const ku = (e) => { if (e.key === 'Escape') { clearTimeout(escT); escT = null; } };
    addEventListener('keydown', kd); addEventListener('keyup', ku);
    const loop = (ts) => {
      if (done) return;
      const dt = Math.min(0.05, (ts - last) / 1000); last = ts;
      clock += dt; const t = au.paused || !au.currentTime ? clock : au.currentTime;  // falls back to a clock if audio is blocked
      render(t, dt);
      if (t >= LOGO_AT - 0.1 || au.ended) return finish(false);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
}
