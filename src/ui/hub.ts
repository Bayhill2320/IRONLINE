import { marks, setCtx, tip } from './itemtip';
import { isSidearm, lookOf } from '../data/weapons';
import { gunLayer } from '../game/wear';
// The Hub between raids (approved designs): Stash · Traders · Insurance · Workbench · Operator · Gunsmith,
// then Raid select (risk level) and the Raid summary. Everything saves to the profile as you go.
import { ask, el } from './fx';
import { icon } from './inventory';
import { sfxClick, sfxReload } from '../audio';
import { AttachSlot, item, ITEMS, Trader } from '../data/items';
import { TASKS, TRADERS } from '../data/tasks';
import { WEAPONS, withMods } from '../data/weapons';
import { burden, clone, EQUIP_CAT, Equip, Kit, kitValue, Stack, stacks, value, weight, CARRY } from '../sim/inventory';
import { buy, buyPrice, sell, sellPrice, stock, trend } from '../sim/economy';
import { collectInsurance, repeatLoadout, sortStash, exportSave, importSave, insureCost, newProfile, Profile, Risk, RISK, save, Settlement, STASH_LEVELS, setTest, fillTest, stashAdd, stashCount, stashTake, tierOf, turnIn, REP_TIERS } from '../sim/profile';
import { Loot, move as invMove, quickMove } from '../sim/transfer';
import type { RaidResult } from '../game/RaidScene';
import { NAMES } from '../sim/medical';

const BASE = import.meta.env.BASE_URL + 'assets/';
type Tab = 'stash' | 'traders' | 'insurance' | 'workbench' | 'operator' | 'gunsmith';
const TABS: [Tab, string][] = [['operator', 'OPERATOR'], ['stash', 'STASH'], ['gunsmith', 'GUNSMITH'], ['traders', 'TRADERS'], ['insurance', 'INSURANCE'], ['workbench', 'WORKBENCH']];
const money = (n: number) => `$${Math.round(n).toLocaleString()}`;
const EQ: [Equip, string][] = [['primary', 'PRIMARY'], ['pistol', 'SIDEARM'], ['melee', 'MELEE'], ['helmet', 'HEADWEAR'], ['armor', 'ARMOR'], ['rig', 'TACTICAL RIG'], ['pack', 'BACKPACK']];

function stashLoot(p: Profile): Loot { return { name: 'Stash', kind: 'container', items: p.stash, x: 0, y: 0 }; }
const toLoc = (l: string) => (l.startsWith('stash:') ? `loot:${l.slice(6)}` : l);

/** Character preview: the same layer art the game uses, drawn big. */
const LAYER_RIG: Record<string, string[]> = { rig_light: ['ch0'], rig_assault: ['ch1', 'ch3'] };
function previewLayers(k: Kit): string[] {
  const w = (s?: Stack) => (s ? item(s.id)?.wear : undefined), out = ['skin1', 'boot1', 'pants_2', 'shirt_2'];
  const ar = w(k.equip.armor); if (ar) out.push(ar);
  if (k.equip.rig) out.push(...(LAYER_RIG[k.equip.rig.id] ?? []));
  const pk = w(k.equip.pack); if (pk) out.push(pk);
  const g = k.equip.primary ?? k.equip.pistol; if (g) out.push(gunLayer(item(g.id).gun!));
  out.push('glove_2');
  const hw = w(k.equip.helmet); if (hw) { out.push(hw); if (hw === 'hw_highcut_2') out.push('mt_headset'); }
  return out;
}
const imgCache: Record<string, HTMLImageElement> = {};
function drawPreview(cv: HTMLCanvasElement, k: Kit) {
  const ctx = cv.getContext('2d')!; ctx.imageSmoothingEnabled = false; ctx.clearRect(0, 0, cv.width, cv.height);
  const ls = previewLayers(k); let pending = 0;
  const paint = () => {
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.save(); ctx.translate(cv.width / 2, cv.height / 2); ctx.scale(2.6, 2.6); ctx.rotate((-90 - 40) * Math.PI / 180);
    for (const l of ls) { const im = imgCache[l]; if (im?.complete) { ctx.drawImage(im, 0, 160, 160, 160, -70, -80, 160, 160); ctx.drawImage(im, 0, 0, 160, 160, -70, -80, 160, 160); } }
    ctx.restore();
  };
  for (const l of ls) if (!imgCache[l]) { pending++; const im = new Image(); im.onload = () => { if (--pending <= 0) paint(); }; im.src = `${BASE}img/wear/${l}.png`; imgCache[l] = im; }
  paint();
}

export function hub(root: HTMLElement, p: Profile, start: Tab = 'operator'): Promise<'deploy' | 'menu'> {
  return new Promise((resolve) => {
    let tab: Tab = start, trader: Trader = 'doyle', search = '';
    const s = el('div', 'screen hub fade-in');
    const toast = el('div', 'toast');
    s.innerHTML = `<img class="bg" src="${BASE}img/menu_dusk.png" alt=""><div class="hub-shade"></div><div class="hub-in"></div>`;
    s.append(toast); root.append(s);
    const inner = s.querySelector('.hub-in') as HTMLElement;
    const say = (t: string) => { toast.textContent = t; toast.classList.add('on'); clearTimeout((say as unknown as { t: number }).t); (say as unknown as { t: number }).t = window.setTimeout(() => toast.classList.remove('on'), 2200); };
    for (const m of collectInsurance(p, Math.random)) p.mail.push(m);
    if (p.mail.length) { setTimeout(() => say(p.mail.join(' · ')), 300); p.mail = []; }
    save(p);
    const done = (r: 'deploy' | 'menu') => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); setCtx(null); s.remove(); resolve(r); };

    // --------------------------------------------------------------- slots shared by Operator and Stash
    const qty = (st: Stack) => { const d = item(st.id); return d.cat === 'cash' ? money(st.n) : d.uses && d.uses > 1 ? `${st.n}/${d.uses}` : st.n > 1 ? String(st.n) : ''; };
    const slot = (loc: string, st: Stack | null | undefined) => st
      ? `<div class="iv-slot${search && !item(st.id).name.toLowerCase().includes(search) ? ' dim' : ''}" data-loc="${loc}" ${tip(st)}>${icon(st)}<i>${qty(st)}</i>${marks(st)}${st.ins ? '<b class="ins">I</b>' : ''}</div>`
      : `<div class="iv-slot empty" data-loc="${loc}"></div>`;
    const eqRow = (e: Equip, label: string) => { const st = p.kit.equip[e]; return `<div class="iv-eq" data-loc="equip:${e}" ${st ? tip(st) : ''}><div class="iv-eqic">${st ? icon(st, 48) : ''}</div>
      <div class="iv-eqtx"><span>${label}</span><b>${st ? item(st.id).name : '—'}</b><small>${st ? (item(st.id).armor?.cls ? `Class ${item(st.id).armor!.cls}` : item(st.id).slots ? `${item(st.id).slots} slots` : '') + (st.ins ? ' · insured' : '') : ''}</small></div></div>`; };
    const boxes = () => `<div class="iv-row"><h4>TACTICAL RIG</h4></div>${p.kit.rig.length ? `<div class="iv-grid">${p.kit.rig.map((x, i) => slot(`rig:${i}`, x)).join('')}</div>` : '<div class="iv-empty">No rig</div>'}
      <div class="iv-row"><h4>POCKETS</h4></div><div class="iv-grid">${p.kit.pockets.map((x, i) => slot(`pockets:${i}`, x)).join('')}</div>
      <div class="iv-row"><h4>BACKPACK</h4></div>${p.kit.pack.length ? `<div class="iv-grid">${p.kit.pack.map((x, i) => slot(`pack:${i}`, x)).join('')}</div>` : '<div class="iv-empty">No backpack</div>'}
      <div class="iv-row"><h4>SECURE POUCH</h4><small>Kept if you die (not on ALL IN)</small></div><div class="iv-grid">${p.kit.secure.map((x, i) => slot(`secure:${i}`, x)).join('')}</div>`;
    const stashGrid = () => `<div class="iv-row"><h4>STASH</h4><small>${p.stash.filter(Boolean).length} / ${p.stash.length} · Workbench adds shelving</small></div>
      <div class="hub-tools"><input class="hub-search" placeholder="Search the stash" value="${search.replace(/"/g, '')}"><a data-act="sort">SORT &amp; MERGE</a><a data-act="loot2stash">FOUND LOOT → STASH</a><a data-act="selljunk">SELL ALL JUNK</a><a data-act="insall">INSURE ALL</a><a data-act="repeat">REPEAT LAST LOADOUT</a></div>
      <div class="iv-grid stash">${p.stash.map((x, i) => slot(`stash:${i}`, x)).join('')}</div>`;
    const kitLine = () => { const kg = weight(p.kit); return `<div class="hub-kitline"><span>WEIGHT <b style="color:${burden(p.kit) > 0 ? '#E8772E' : ''}">${kg} / ${CARRY} kg</b></span><span>KIT VALUE <b>${money(kitValue(p.kit))}</b></span></div>`; };

    // --------------------------------------------------------------- tabs
    const views: Record<Tab, () => string> = {
      operator: () => `<div class="hub-cols"><div class="hub-col" style="width:380px">${EQ.map(([e, l]) => eqRow(e, l)).join('')}${kitLine()}</div>
        <div class="hub-col hub-prev"><canvas width="420" height="420"></canvas><small>Drag gear from the stash onto a slot to wear it. What you wear shows in the raid.</small></div>
        <div class="hub-col" style="flex:1">${stashGrid()}</div></div>`,
      stash: () => `<div class="hub-cols"><div class="hub-col" style="width:560px">${boxes()}${kitLine()}</div><div class="hub-col" style="flex:1">${stashGrid()}
        <div class="iv-keys"><span><b>Drag</b> to move</span><span><b>Shift/Ctrl-click</b> quick move</span><span><b>Right-click</b> more</span><span>Sell at Traders</span></div></div></div>`,
      gunsmith: () => gunsmith(),
      traders: () => traders(),
      insurance: () => insurance(),
      workbench: () => workbench(),
    };
    function gunsmith(): string {
      const g = p.kit.equip.primary;
      if (!g) return '<div class="hub-empty">Equip a primary weapon first (Operator).</div>';
      const d = item(g.id), base = WEAPONS[d.gun!], mods = Object.values(g.mods ?? {}).filter(Boolean).map((m) => item(m!).attach!.mods), cur = withMods(base, mods);
      const SL: [AttachSlot, string][] = [['optic', 'OPTIC'], ['muzzle', 'MUZZLE'], ['under', 'UNDER'], ['light', 'RAIL · LIGHT'], ['laser', 'LASER']];
      const parts = Object.values(ITEMS).filter((x) => x.attach && x.attach.guns.includes(d.gun!));
      const stat = (n: string, a: number, b: number, lowerBetter = true, f = (v: number) => v.toFixed(2)) => {
        const better = lowerBetter ? b < a : b > a, diff = Math.abs(b - a) > 1e-6;
        return `<div><span>${n}</span><b>${f(b)}</b>${diff ? `<em style="color:${better ? 'var(--ok)' : 'var(--acc)'}">${better ? '▲' : '▼'}</em>` : ''}</div>`;
      };
      return `<div class="hub-cols"><div class="hub-col" style="flex:1"><h3>${d.name.toUpperCase()}</h3>
        <div class="gs-gun"><img src="${BASE}img/hud_${lookOf(d.gun!)}.png" alt=""></div>
        <div class="gs-slots">${SL.map(([k, n]) => { const m = g.mods?.[k]; const ok = parts.some((x) => x.attach!.slot === k);
          return `<div class="gs-slot ${ok ? '' : 'na'}"><span>${n}</span><b>${m ? item(m).name : ok ? 'Empty' : 'Not on this gun'}</b>${m ? `<a data-act="detach" data-k="${k}">Remove</a>` : ''}</div>`; }).join('')}</div>
        <div class="gs-stats">${stat('ADS spread °', base.ads, cur.ads)}${stat('Hip spread °', base.hip, cur.hip)}${stat('Bloom per shot', base.bloom, cur.bloom)}${stat('Kick', base.kick, cur.kick, true, (v) => v.toFixed(0))}
          ${stat('Heard at (m)', base.loud, cur.loud, true, (v) => v.toFixed(0))}${stat('ADS time (s)', base.adsTime, cur.adsTime)}<div><span>Suppressed</span><b>${cur.suppressed ? 'YES' : 'NO'}</b></div></div></div>
        <div class="hub-col" style="width:440px"><h3>FITS THIS GUN</h3>${parts.map((x) => { const have = stashCount(p, x.id);
          const m = x.attach!.mods, line = [m.ads && `ADS ${m.ads > 0 ? '+' : ''}${m.ads}`, m.hip && `hip ${m.hip}`, m.bloom && `bloom ${m.bloom}`, m.kick && `kick ${m.kick}`, m.suppressed && 'suppressed', m.loud && `noise ${m.loud > 0 ? '+' : ''}${Math.round(m.loud * 100)}%`].filter(Boolean).join(' · ');
          return `<div class="tr-row"><div class="tr-ic">${icon({ uid: 0, id: x.id, n: 1 }, 40)}</div><div class="tr-tx"><b>${x.name}</b><small>${x.attach!.slot.toUpperCase()} · ${line || 'light for dark rooms'}</small></div>
            <div class="tr-act">${have ? `<a data-act="attach" data-id="${x.id}">Fit (${have} in stash)</a>` : '<small>Buy from Doyle</small>'}</div></div>`; }).join('')}</div></div>`;
    }
    function traders(): string {
      const T = TRADERS[trader], tier = tierOf(p.rep[trader]), next = REP_TIERS[tier] ?? null;
      const list = (Object.keys(TRADERS) as Trader[]).map((t) => `<div class="tr-who ${t === trader ? 'on' : ''}" data-act="trader" data-t="${t}"><b>${TRADERS[t].name.toUpperCase()}</b><small>${TRADERS[t].role} · tier ${tierOf(p.rep[t])}</small></div>`).join('');
      const spark = (id: string) => { const v = trend(id, p.raids); return `<svg width="60" height="16" viewBox="0 0 60 16"><polyline fill="none" stroke="rgba(236,234,228,.5)" stroke-width="1" points="${v.map((x, i) => `${i * 10},${8 - x * 30}`).join(' ')}"/></svg>`; };
      const offers = stock(p, trader).map((o, i) => `<div class="tr-row ${o.locked ? 'locked' : ''}"><div class="tr-ic">${icon({ uid: 0, id: o.d.id, n: 1 }, 40)}</div>
        <div class="tr-tx"><b>${o.d.name}${o.lot > 1 ? ` × ${o.lot}` : ''}</b><small>${o.locked ? `Tier ${o.tier}` : o.d.cat}</small></div>${spark(o.d.id)}
        <div class="tr-act"><b>${money(o.price)}</b>${o.locked ? '<small>Locked</small>' : `<a data-act="buy" data-i="${i}">Buy</a>`}</div></div>`).join('');
      const sells = p.stash.map((x, i) => (x ? `<div class="tr-row"><div class="tr-ic">${icon(x, 40)}</div><div class="tr-tx"><b>${item(x.id).name}</b><small>${qty(x) || '1'}</small></div>
        <div class="tr-act"><b>${money(sellPrice(x, p.raids))}</b><a data-act="sell" data-i="${i}">Sell</a></div></div>` : '')).join('');
      const tasks = TASKS.filter((t) => t.by === trader).map((t) => { const ts = p.tasks[t.id];
        const prog = !ts ? 'Locked' : ts.state === 'done' ? 'Done' : t.kind === 'fetch' ? `${Math.min(stashCount(p, t.item!), t.n)} / ${t.n} in stash` : `${ts.progress} / ${t.n}`;
        return `<div class="tk ${!ts ? 'locked' : ts.state}"><b>${t.title}</b><p>${t.brief}</p><small>${prog} · reward ${money(t.reward.cash)}${t.reward.item ? ` + ${item(t.reward.item[0]).name}` : ''} · +${t.reward.rep} rep</small>
          ${ts?.state === 'active' ? `<a data-act="turnin" data-id="${t.id}">Turn in</a>` : ''}</div>`; }).join('');
      return `<div class="hub-cols"><div class="hub-col" style="width:230px">${list}<div class="tr-rep"><small>REPUTATION</small><b>${p.rep[trader]}</b>${next ? `<span>Tier ${tier + 1} at ${next}</span>` : '<span>Top tier</span>'}</div></div>
        <div class="hub-col" style="flex:1"><h3>${T.name.toUpperCase()} · ${T.role.toUpperCase()}</h3><p class="tr-line">${T.line}</p><div class="tr-list">${offers}</div></div>
        <div class="hub-col" style="width:420px"><h3>TASKS</h3>${tasks}<h3 style="margin-top:14px">SELL FROM STASH</h3><div class="tr-list short">${sells || '<small class="dim">Nothing in the stash.</small>'}</div></div></div>`;
    }
    function insurance(): string {
      const all = [...EQ.map(([e]) => p.kit.equip[e]).filter(Boolean) as Stack[], ...stacks(p.kit)].filter((x) => value(x) >= 200 && item(x.id).cat !== 'cash');
      const rows = all.map((x) => `<div class="tr-row"><div class="tr-ic">${icon(x, 40)}</div><div class="tr-tx"><b>${item(x.id).name}</b><small>Worth ${money(value(x))}</small></div>
        <div class="tr-act">${x.ins ? `<small>Insured · ${x.ins}</small>` : `<a data-act="ins" data-u="${x.uid}" data-k="premium">Premium ${money(insureCost(x, 'premium'))}</a><a data-act="ins" data-u="${x.uid}" data-k="cheap">Cheap ${money(insureCost(x, 'cheap'))}</a>`}</div></div>`).join('');
      const back = p.insured.map((x) => `<div class="tr-row"><div class="tr-ic">${icon(x.s, 40)}</div><div class="tr-tx"><b>${item(x.s.id).name}</b><small>Back after raid ${x.back}${x.lossChance ? ' · small chance it\'s lost' : ''}</small></div></div>`).join('');
      return `<div class="hub-cols"><div class="hub-col" style="flex:1"><h3>INSURE WHAT YOU CARRY</h3><p class="tr-line">Only applies on STANDARD raids. Premium comes back after 1 raid; cheap after 2, with a 10% chance it's not recovered. Insurance lasts until the item is lost.</p>
        <div class="tr-list">${rows || '<small class="dim">Nothing worth insuring.</small>'}</div></div><div class="hub-col" style="width:420px"><h3>ON ITS WAY BACK</h3>${back || '<small class="dim">Nothing pending.</small>'}</div></div>`;
    }
    function workbench(): string {
      const lv = p.stashLevel, nx = STASH_LEVELS[lv + 1];
      return `<div class="hub-cols"><div class="hub-col" style="flex:1"><h3>STASH SHELVING</h3><p class="tr-line">Level ${lv + 1} · ${STASH_LEVELS[lv].slots} slots.</p>
        ${nx ? `<div class="tk"><b>Level ${lv + 2} · ${nx.slots} slots</b><p>${money(nx.cost)}${nx.needs.map(([id, n]) => ` + ${n} × ${item(id).name} (${stashCount(p, id)} in stash)`).join('')}</p><a data-act="upgrade">Build</a></div>` : '<small class="dim">Fully built.</small>'}
        <h3 style="margin-top:24px">SAVE</h3><p class="tr-line">Your profile saves in this browser automatically. Export a copy so a cleared browser never costs you progress.</p>
        <div class="wb-btns"><a data-act="export">Export save</a><a data-act="import">Import save</a><a data-act="reset">Start a new profile</a></div></div></div>`;
    }

    // --------------------------------------------------------------- render + actions
    const render = () => {
      inner.innerHTML = `<div class="hub-top"><div class="hm-tabs">${TABS.map(([t, n]) => `<span class="${t === tab ? 'on' : ''}" data-tab="${t}">${n}</span>`).join('')}</div>
        ${p.test ? '<span class="hub-tests"><button type="button" data-act="refill" class="hub-test on" title="Test mode is on. Put one of everything back in the stash.">TEST · REFILL</button><button type="button" data-act="test" class="hub-test on" title="Turn test mode off: your real profile comes back exactly as it was.">TEST · OFF</button></span>'
          : '<span class="hub-tests"><button type="button" data-act="test" class="hub-test" title="Test mode: every gun, item and upgrade unlocked, nothing lost when you die. Your real profile is set aside and comes back when you turn it off.">TEST MODE</button></span>'}
        <div class="hub-bank"><small>BANK</small><b>${money(p.bank)}</b></div><button type="button" data-act="menu" class="hub-btn dim">MENU</button><button type="button" data-act="deploy" class="hub-btn">DEPLOY</button></div>
        <div class="hub-body">${views[tab]()}</div>`;
      const cv = inner.querySelector('.hub-prev canvas') as HTMLCanvasElement | null; if (cv) drawPreview(cv, p.kit);
    };
    const changed = () => { save(p); render(); };
    let drag: { from: string; ghost: HTMLElement } | null = null;
    const mv = (e: PointerEvent) => { if (drag) drag.ghost.style.transform = `translate(${e.clientX - 30}px, ${e.clientY - 30}px)`; };
    const up = (e: PointerEvent) => {
      if (!drag) return; const from = drag.from; drag.ghost.remove(); drag = null;
      const t = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null, to = (t?.closest('[data-loc]') as HTMLElement | null)?.dataset.loc;
      if (!to) return;
      const m = invMove(p.kit, stashLoot(p), toLoc(from), toLoc(to)); if (m) say(m); changed();
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
    inner.addEventListener('pointerdown', (e) => {
      const tEl = e.target as HTMLElement;
      const tb = tEl.closest('[data-tab]') as HTMLElement | null; if (tb) { tab = tb.dataset.tab as Tab; sfxClick(); render(); return; }
      const locEl = tEl.closest('[data-loc]') as HTMLElement | null;
      if (locEl && !locEl.classList.contains('empty')) {
        const loc = locEl.dataset.loc!;
        if (e.button === 2) return;
        if (e.shiftKey || e.ctrlKey) { const L = stashLoot(p), m = quickMove(p.kit, L, toLoc(loc)); if (m) say(m); changed(); return; }
        const ic = locEl.querySelector('.iv-eqic') ?? locEl;
        drag = { from: loc, ghost: el('div', 'hm-ghost iv-ghost', ic.innerHTML) }; document.body.append(drag.ghost); mv(e); e.preventDefault(); return;
      }
      const a = tEl.closest('[data-act]') as HTMLElement | null; if (!a) return;
      act(a.dataset.act!, a.dataset);
    });
    // 0.6.5: search box, right-click menu
    inner.addEventListener('input', (e) => { const t = e.target as HTMLInputElement; if (!t.classList.contains('hub-search')) return; search = t.value.trim().toLowerCase(); inner.querySelectorAll('.iv-grid.stash .iv-slot').forEach((x) => { const id = (x as HTMLElement).dataset.tip; x.classList.toggle('dim', !!search && !!id && !item(id).name.toLowerCase().includes(search)); }); });
    const best = (st: Stack) => (['doyle', 'mae', 'ruiz', 'okafor'] as Trader[]).sort((a, b) => p.rep[b] - p.rep[a])[0];
    setCtx((loc) => {
      const L = stashLoot(p), from = toLoc(loc), [w, i] = loc.split(':'), st = w === 'stash' ? p.stash[+i] : w === 'equip' ? p.kit.equip[i as Equip] : (p.kit[w as 'rig'] ?? [])[+i];
      if (!st) return [];
      const d = item(st.id), out: [string, () => void][] = [];
      const slot = (Object.keys(EQUIP_CAT) as Equip[]).find((e) => EQUIP_CAT[e] === d.cat && (e !== 'pistol' || isSidearm(d.gun)) && (e !== 'primary' || !isSidearm(d.gun)));
      if (slot && w !== 'equip') out.push([`Equip (${slot})`, () => { const m = invMove(p.kit, L, from, `equip:${slot}`); if (m) say(m); changed(); }]);
      out.push([w === 'stash' ? 'Move to kit' : 'Move to stash', () => { const m = quickMove(p.kit, L, from); if (m) say(m); changed(); }]);
      if (w === 'stash') out.push([`Sell · ${money(sellPrice(st, p.raids))}`, () => { const got = sell(p, +i, best(st)); say(`Sold for ${money(got)}`); changed(); }]);
      out.push(['Discard', () => { if (w === 'stash') p.stash[+i] = null; else if (w === 'equip') delete p.kit.equip[i as Equip]; else (p.kit[w as 'rig'])[+i] = null; say(`${d.name} discarded`); changed(); }]);
      return out;
    });
    function act(k: string, d: DOMStringMap) {
      sfxClick();
      if (k === 'sort') { sortStash(p); say('Stash sorted'); return changed(); }
      if (k === 'loot2stash') { let n = 0; for (const b of ['pack', 'pockets', 'rig'] as const) p.kit[b].forEach((x, j) => { if (x?.found && !stashAdd(p, x)) { p.kit[b][j] = null; n++; } }); say(n ? `${n} found item${n > 1 ? 's' : ''} moved to the stash` : 'No found loot in your kit (or the stash is full)'); return changed(); }
      if (k === 'selljunk') { let got = 0, n = 0; p.stash.forEach((x, j) => { if (x && item(x.id).cat === 'valuable') { got += sell(p, j, best(x)); n++; } }); say(n ? `Sold ${n} item${n > 1 ? 's' : ''} for ${money(got)}` : 'No junk to sell'); return changed(); }
      if (k === 'insall') {
        let c = 0, n = 0; for (const x of [...Object.values(p.kit.equip), ...stacks(p.kit)].filter(Boolean) as Stack[]) { if (x.ins || value(x) < 200 || item(x.id).cat === 'cash') continue; const k2 = insureCost(x, 'premium'); if (p.bank < k2) break; p.bank -= k2; c += k2; x.ins = 'premium'; n++; }
        say(n ? `Insured ${n} item${n > 1 ? 's' : ''} for ${money(c)}` : 'Nothing left to insure (or not enough money)'); return changed();
      }
      if (k === 'repeat') { say(repeatLoadout(p, (id) => buyPrice(item(id), p.raids))); return changed(); }
      if (k === 'deploy') return done('deploy');
      if (k === 'menu') return done('menu');
      if (k === 'trader') { trader = d.t as Trader; return render(); }
      if (k === 'buy') { const o = stock(p, trader)[+d.i!], m = buy(p, o); if (m) say(m); else { say(`Bought ${o.d.name}`); sfxReload('mode'); } return changed(); }
      if (k === 'sell') { const got = sell(p, +d.i!, trader); say(`Sold for ${money(got)}`); return changed(); }
      if (k === 'turnin') { const m = turnIn(p, d.id!); say(m ?? 'Task complete'); return changed(); }
      if (k === 'ins') {
        const u = +d.u!, all = [...Object.values(p.kit.equip), ...stacks(p.kit)].filter(Boolean) as Stack[], st = all.find((x) => x.uid === u); if (!st) return;
        const c = insureCost(st, d.k as 'premium' | 'cheap'); if (p.bank < c) return say('Not enough money');
        p.bank -= c; st.ins = d.k as 'premium' | 'cheap'; say(`${item(st.id).name} insured`); return changed();
      }
      if (k === 'upgrade') {
        const nx = STASH_LEVELS[p.stashLevel + 1]; if (!nx) return;
        if (p.bank < nx.cost) return say('Not enough money');
        for (const [id, n] of nx.needs) if (stashCount(p, id) < n) return say(`Need ${n} × ${item(id).name}`);
        p.bank -= nx.cost; for (const [id, n] of nx.needs) stashTake(p, id, n);
        p.stashLevel++; while (p.stash.length < nx.slots) p.stash.push(null); say('Shelving built'); return changed();
      }
      if (k === 'attach') {
        const g = p.kit.equip.primary!, x = item(d.id!), sl = x.attach!.slot;
        if (stashTake(p, x.id, 1) < 1) return;
        const old = g.mods?.[sl]; g.mods = { ...(g.mods ?? {}), [sl]: x.id };
        if (old) stashAdd(p, { uid: Date.now(), id: old, n: 1 }); return changed();
      }
      if (k === 'detach') {
        const g = p.kit.equip.primary!, sl = d.k as AttachSlot, m = g.mods?.[sl]; if (!m) return;
        if (stashAdd(p, { uid: Date.now(), id: m, n: 1 })) return say('Stash is full');
        delete g.mods![sl]; return changed();
      }
      if (k === 'refill') { fillTest(p); say('Stash refilled: everything in the game'); return changed(); }
      if (k === 'test') {
        void (p.test ? Promise.resolve(true) : ask('Turn on TEST MODE? Every gun, attachment, armour and item is unlocked with $10M, and nothing is lost when you die. Your real profile is set aside and comes back exactly as it was when you turn test mode off.', 'TURN ON')).then((ok) => {
          if (!ok) return;
          const np = setTest(p, !p.test); delete p.test; Object.assign(p, np);
          say(p.test ? 'Test mode on: everything is in your stash' : 'Test mode off: your real profile is back'); changed();
        });
        return;
      }
      if (k === 'export') {
        const blob = new Blob([exportSave(p)], { type: 'application/json' }), a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = `ironline-save-${new Date().toISOString().slice(0, 10)}.json`; a.click(); return say('Save exported');
      }
      if (k === 'import') {
        const f = document.createElement('input'); f.type = 'file'; f.accept = '.json,application/json';
        f.onchange = async () => { try { const np = importSave(await f.files![0].text()); Object.assign(p, np); say('Save imported'); changed(); } catch { say('That file is not an IRONLINE save'); } };
        f.click(); return;
      }
      if (k === 'reset') { void confirmReset().then((ok) => { if (!ok) return; Object.assign(p, newProfile()); say('New profile started'); changed(); }); return; }
    }
    function confirmReset() { return ask('Start a new profile? Your current stash, money and progress will be replaced. (Export first if you want to keep it.)', 'START OVER'); }
    render();
  });
}

// ---------------------------------------------------------------------------------------------- raid select
export interface DeployChoice { risk: Risk; light: 'day' | 'dusk' | 'night'; weather: 'overcast' | 'clear' | 'rain' | 'fog' }
const BIOMES = ['Willamette Valley', 'Puget Sound', 'Olympic Forest', 'Los Angeles Basin', 'Sonoran Airfield', 'Kenai Pass', 'Big Sur Coast', 'Bay Area Bridges'];
export function raidSelect(root: HTMLElement, p: Profile): Promise<DeployChoice | null> {
  return new Promise((resolve) => {
    const r = Math.random(), w = Math.random();
    const light = r < 0.5 ? 'day' : r < 0.85 ? 'dusk' : 'night', weather = w < 0.45 ? 'overcast' : w < 0.65 ? 'clear' : w < 0.85 ? 'rain' : 'fog';
    let risk: Risk = 'standard';
    const s = el('div', 'screen hub fade-in'); s.innerHTML = `<img class="bg" src="${BASE}img/menu_dusk.png" alt=""><div class="hub-shade"></div><div class="hub-in"></div>`;
    const inner = s.querySelector('.hub-in') as HTMLElement; root.append(s);
    const render = () => {
      const val = kitValue(p.kit), ins = [...Object.values(p.kit.equip), ...stacks(p.kit)].filter((x) => x?.ins).length;
      inner.innerHTML = `<div class="hub-top"><h2 class="rs-h">RAID SELECT</h2><div class="hub-bank"><small>BANK</small><b>${money(p.bank)}</b></div><button type="button" data-act="back" class="hub-btn dim">BACK</button></div>
      <div class="hub-cols"><div class="hub-col" style="width:300px">${BIOMES.map((b, i) => `<div class="rs-b ${i ? 'off' : 'on'}"><b>${b.toUpperCase()}</b><small>${i ? 'Not yet surveyed' : 'The full valley · 1.5 × 1.1 km'}</small></div>`).join('')}</div>
        <div class="hub-col" style="flex:1"><h3>CONDITIONS</h3><div class="rs-cond"><div><small>INSERT</small><b>${light.toUpperCase()}</b></div><div><small>WEATHER</small><b>${weather.toUpperCase()}</b></div><div><small>RAID LENGTH</small><b>35:00</b></div><div><small>TEMPERATURE</small><b>${light === 'night' ? 9 : light === 'dusk' ? 13 : 17}°C</b></div></div>
          <h3 style="margin-top:20px">RISK</h3><div class="rs-risk">${(Object.keys(RISK) as Risk[]).map((k) => `<div class="rs-r ${k === risk ? 'on' : ''}" data-act="risk" data-k="${k}"><b>${RISK[k].name}</b><p>${RISK[k].line}</p>
            <small>${k === 'safe' ? `Entry ${money(RISK[k].fee)} · rewards ×0.5` : k === 'allin' ? `Rewards ×2 + ${money(RISK[k].bonus)}` : 'Rewards ×1'}</small></div>`).join('')}</div></div>
        <div class="hub-col" style="width:360px"><h3>YOUR KIT</h3>${EQ.map(([e, l]) => `<div class="rs-k"><span>${l}</span><b>${p.kit.equip[e] ? item(p.kit.equip[e]!.id).name : '—'}</b></div>`).join('')}
          <div class="rs-k"><span>WEIGHT</span><b>${weight(p.kit)} / ${CARRY} kg</b></div><div class="rs-k"><span>VALUE AT RISK</span><b>${money(risk === 'safe' ? 0 : val)}</b></div><div class="rs-k"><span>INSURED ITEMS</span><b>${risk === 'standard' ? ins : 'n/a'}</b></div>
          <button type="button" data-act="go" class="hub-btn big">DEPLOY</button></div></div>`;
    };
    inner.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null; if (!a) return; sfxClick();
      if (a.dataset.act === 'risk') { risk = a.dataset.k as Risk; return render(); }
      if (a.dataset.act === 'back') { s.remove(); return resolve(null); }
      if (a.dataset.act === 'go') {
        if (RISK[risk].fee > p.bank) { a.textContent = 'NOT ENOUGH FOR THE ENTRY FEE'; return; }
        const go = () => { p.bank -= RISK[risk].fee; save(p); s.remove(); resolve({ risk, light, weather }); };
        if (!p.kit.equip.primary && !p.kit.equip.pistol) { void ask('You have no weapon equipped. Deploy anyway?', 'DEPLOY').then((ok) => { if (ok) go(); }); return; }
        go();
      }
    });
    render();
  });
}

// ---------------------------------------------------------------------------------------------- summary
export function raidSummary(root: HTMLElement, r: RaidResult, st: Settlement, risk: Risk, p: Profile): Promise<void> {
  return new Promise((res) => {
    const head = { extracted: ['EXTRACTED', 'var(--ok)'], kia: ['KILLED IN ACTION', 'var(--dng)'], mia: ['MISSING IN ACTION', 'var(--dng)'], quit: ['LEFT THE RAID', 'var(--mut)'], saved: ['SAVED', 'var(--mut)'] }[r.outcome];
    const m = Math.floor(r.time / 60), sec = String(Math.floor(r.time % 60)).padStart(2, '0');
    const lostRows = st.lost.slice(0, 12).map((x) => `<div class="sm-i">${icon(x, 36)}<span>${item(x.id).name}</span></div>`).join('');
    const tasks = TASKS.filter((t) => p.tasks[t.id]?.state === 'active' && (t.kind !== 'fetch')).map((t) => `<div class="rs-k"><span>${t.title.toUpperCase()}</span><b>${p.tasks[t.id].progress} / ${t.n}</b></div>`).join('');
    const s = el('div', 'screen summary sm fade-in', `
      <small style="color:${head[1]}">${head[0]} · ${RISK[risk].name}</small><h1>${r.outcome === 'extracted' ? (r.extract ?? '').replace('EXTRACT · ', '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : r.place}</h1>
      <p>Willamette Valley · ${m}:${sec} into the raid${r.killedBy ? ` · killed by ${r.killedBy}` : ''}${r.fatal ? ` · ${r.fatal}` : ''}</p>
      <div class="stats"><div><b>${m}:${sec}</b><span>TIME IN RAID</span></div><div><b>${r.shots} / ${r.hits}</b><span>SHOTS / HITS</span></div><div><b>${r.kills}</b><span>KILLS</span></div>
        <div><b>${money(st.payout)}</b><span>EXTRACT REWARD</span></div><div><b>${money(st.cashIn)}</b><span>CASH BANKED</span></div><div><b>${money(st.foundValue)}</b><span>LOOT FOUND</span></div></div>
      <div class="sm-cols"><div><h3>${r.outcome === 'extracted' ? 'YOU KEPT EVERYTHING' : st.lost.length ? 'LOST' : 'NOTHING LOST'}</h3><div class="sm-list">${lostRows}${st.lost.length > 12 ? `<small>+ ${st.lost.length - 12} more</small>` : ''}</div>
        ${st.insuredLost.length ? `<p class="dim">${st.insuredLost.length} insured item${st.insuredLost.length > 1 ? 's' : ''} will come back.</p>` : ''}${st.notes.map((n) => `<p class="dim">${n}</p>`).join('')}</div>
        <div><h3>TASKS</h3>${tasks || '<small class="dim">Fetch tasks are turned in at the trader.</small>'}</div></div>
      <button type="button">CONTINUE</button>`);
    root.append(s); const b = s.querySelector('button')!; b.focus();
    b.addEventListener('click', () => { s.remove(); res(); });
  });
}
export { EQUIP_CAT, NAMES, clone };
