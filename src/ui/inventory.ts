import { marks, tip } from './itemtip';
import { lookOf } from '../data/weapons';
import { WEARBOX } from '../data/wearbox';
const SHEET_W = 2880, SHEET_H = 1120;   // layer sheets: 18 x 7 frames of 160 px (tools/anim.py)
// INVENTORY tab of the in-raid screen (approved Inventory & loot design): YOU | rig + pockets + backpack + secure | the body or container.
// Drag to move, Shift-click to send across, F takes everything.
import { item } from '../data/items';
import { Box, burden, CARRY, Equip, Kit, Stack, value, weight } from '../sim/inventory';
import { Loot } from '../sim/transfer';

const B = import.meta.env.BASE_URL + 'assets/';
const GLYPH: Record<string, string> = {
  ammo: '<rect x="12" y="8" width="5" height="22" rx="2"/><rect x="20" y="8" width="5" height="22" rx="2"/><rect x="28" y="8" width="5" height="22" rx="2"/>',
  med: '<rect x="8" y="14" width="28" height="12" rx="3"/><line x1="16" y1="14" x2="16" y2="26"/><line x1="28" y1="14" x2="28" y2="26"/>',
  nade: '<circle cx="22" cy="22" r="9"/><rect x="19" y="8" width="6" height="5"/><line x1="25" y1="10" x2="31" y2="8"/>',
  valuable: '<circle cx="22" cy="20" r="9"/><circle cx="22" cy="20" r="3"/>',
  cash: '<rect x="6" y="12" width="32" height="16" rx="2"/><circle cx="22" cy="20" r="4"/>',
  task: '<rect x="10" y="10" width="24" height="20" rx="1"/><line x1="10" y1="16" x2="34" y2="16"/>',
  attachment: '<rect x="8" y="16" width="28" height="8" rx="2"/><circle cx="16" cy="20" r="2"/>',
  melee: '<path d="M8 30 L30 8 L34 12 L14 32 Z"/><line x1="12" y1="26" x2="18" y2="32"/>',
  gear: '<circle cx="15" cy="20" r="7"/><circle cx="29" cy="20" r="7"/><line x1="22" y1="20" x2="22" y2="20"/>',
  game: '<path d="M10 26 Q22 6 34 26 Q22 32 10 26 Z"/>',
};
const WEAR_ICON: Record<string, string> = { rig_light: 'ch0', rig_assault: 'ch1' };

export function icon(s: Stack, px = 56): string {
  const d = item(s.id);
  if (d.cat === 'weapon') return `<img class="ic-w" src="${B}img/hud_${lookOf(d.gun!)}.png" alt="" style="max-width:${px + 10}px">`;
  const w = WEAR_ICON[s.id] ?? d.wear;
  if (w) {
    const [x0, y0, x1, y1] = WEARBOX[w] ?? [20, 20, 140, 140], side = Math.max(x1 - x0, y1 - y0, 14), k = (px * 0.9) / side;
    const ox = (px - (x1 - x0) * k) / 2 - x0 * k, oy = (px - (y1 - y0) * k) / 2 - y0 * k;
    return `<span class="ic-l" style="width:${px}px;height:${px}px;background-image:url(${B}img/wear/${w}.png);background-size:${SHEET_W * k}px ${SHEET_H * k}px;background-position:${ox}px ${oy}px"></span>`;
  }
  return `<svg width="${px * 0.72}" height="${px * 0.66}" viewBox="0 0 44 40" aria-hidden="true"><g fill="none" stroke="#ECEAE4" stroke-width="1.6" opacity=".85">${GLYPH[d.id.startsWith('g_') ? 'game' : d.cat] ?? GLYPH.task}</g></svg>`;
}
function qty(s: Stack) {
  const d = item(s.id);
  if (d.cat === 'cash') return `$${s.n.toLocaleString()}`;
  if (d.uses && d.uses > 1) return `${s.n}/${d.uses}`;
  return s.n > 1 ? String(s.n) : '';
}
const slot = (loc: string, s: Stack | null | undefined, extra = '') =>
  s ? `<div class="iv-slot ${extra}" data-loc="${loc}" ${tip(s)}>${icon(s)}<i>${qty(s)}</i>${marks(s)}</div>`
    : `<div class="iv-slot empty ${extra}" data-loc="${loc}"></div>`;
const EQ: [Equip, string][] = [['primary', 'PRIMARY'], ['pistol', 'SIDEARM'], ['melee', 'MELEE'], ['helmet', 'HEADWEAR'], ['armor', 'ARMOR'], ['rig', 'TACTICAL RIG'], ['pack', 'BACKPACK']];

export function inventoryHtml(k: Kit, L: Loot | null, searching: number | null): string {
  const eqRow = (e: Equip, label: string, s: Stack | undefined, pre = 'equip') => `<div class="iv-eq" data-loc="${pre}:${e}" ${s ? tip(s) : ''}>
    <div class="iv-eqic">${s ? icon(s, 48) : ''}</div><div class="iv-eqtx"><span>${label}</span><b>${s ? item(s.id).name : '—'}</b>
    <small>${s ? eqNote(s) : ''}</small></div></div>`;
  const grid = (box: Box, n?: number) => `<div class="iv-grid">${k[box].slice(0, n ?? k[box].length).map((s, i) => slot(`${box}:${i}`, s)).join('')}</div>`;
  const kg = weight(k), bur = burden(k);
  let right = `<div class="iv-none">Nothing to loot here.<br><small>Walk up to a body, a register, a shelf or a car and press <b>F</b>. Drag items here to drop them on the ground.</small></div>`;
  if (L) {
    if (searching !== null) right = `<div class="iv-search"><b>${L.name.toUpperCase()}</b><small>Going through their gear…</small><div class="bar"><i style="width:${Math.round(searching * 100)}%"></i></div></div>`;
    else right = `<div class="iv-hd"><span>${L.name.toUpperCase()}</span>${L.kind === 'body' ? '<em>KIA</em>' : ''}</div>
      ${L.equip ? EQ.map(([e, l]) => (L.equip![e] ? eqRow(e, l, L.equip![e], 'lootEquip') : '')).join('') : ''}
      <div class="iv-sub">${L.kind === 'body' ? 'POCKETS & PACK' : L.kind === 'ground' ? 'ON THE GROUND' : 'INSIDE'}</div>
      <div class="iv-grid">${L.items.map((s, i) => slot(`loot:${i}`, s)).join('')}${L.kind === 'ground' ? slot(`loot:${L.items.length}`, null) : ''}</div>
      <div class="iv-keys"><span><b>Drag</b> to move</span><span><b>Shift/Ctrl-click</b> quick move</span><span><b>Right-click</b> more</span><span><b>F</b> take all</span></div>`;
  }
  return `<div class="iv">
    <div class="iv-you"><h3>YOU</h3>${EQ.map(([e, l]) => eqRow(e, l, k.equip[e])).join('')}</div>
    <div class="iv-mid">
      <div class="iv-row"><h4>TACTICAL RIG</h4><small>Quick access · reloads, meds 4/7, grenades</small></div>${k.rig.length ? grid('rig') : '<div class="iv-empty">No rig</div>'}
      <div class="iv-row"><h4>POCKETS</h4><small>Quick access</small></div>${grid('pockets')}
      <div class="iv-row"><h4>BACKPACK</h4><small>No quick reloads from the pack</small></div>${k.pack.length ? grid('pack') : '<div class="iv-empty">No backpack</div>'}
      <div class="iv-row"><h4>SECURE POUCH</h4><small>Kept if you die (not on ALL IN)</small></div>${grid('secure')}
      <div class="iv-wt"><div><span>WEIGHT</span><b style="color:${bur > 0 ? '#E8772E' : '#ECEAE4'}">${kg} / ${CARRY} kg</b></div>
        <div class="bar"><i style="width:${Math.min(100, kg / CARRY * 100)}%;background:${bur > 0 ? '#E8772E' : '#ECEAE4'}"></i></div><small>Over 75%: slower, more tiring, louder footsteps</small></div>
    </div>
    <div class="iv-loot">${right}</div></div>`;
}
function eqNote(s: Stack) {
  const d = item(s.id);
  if (d.armor) return d.armor.cls ? `Class ${d.armor.cls} · ${d.kg} kg` : `${d.kg} kg`;
  if (d.slots) return `${d.slots} slots · ${d.kg} kg`;
  if (d.cat === 'weapon') { const m = Object.values(s.mods ?? {}).filter(Boolean).map((x) => item(x!).name); return m.length ? m.join(' · ') : `${d.kg} kg`; }
  return '';
}
