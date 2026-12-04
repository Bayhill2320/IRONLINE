// 0.6.5 QOL: item names and descriptions on hover (inventory, loot, stash, traders), and a right-click menu
// (use, equip, drop, discard…) that each screen fills in for the slot you clicked.
import { item } from '../data/items';
import { WEAPONS } from '../data/weapons';
import type { Stack } from '../sim/inventory';
import { value } from '../sim/inventory';

/** Attributes to put on any element that shows a stack: hovering it shows the tooltip. */
export const tip = (s: Stack) => `data-tip="${s.id}" data-tipf="${s.found ? 1 : 0}" data-tipv="${value(s)}" data-tipi="${s.ins ?? ''}"`;
/** Small corner labels on a slot: what it's worth and whether you found it in a raid. */
export const marks = (s: Stack) => `<u class="iv-val">${short(value(s))}</u>${s.found ? '<b class="f" title="Found in raid"></b>' : ''}`;
const short = (v: number) => (v >= 10000 ? `$${Math.round(v / 1000)}k` : v >= 1000 ? `$${(v / 1000).toFixed(1)}k` : `$${v}`);

export type CtxItem = [label: string, run: () => void];
let provider: ((loc: string) => CtxItem[]) | null = null;
/** The screen that's open says what its right-click menu offers for a slot. */
export function setCtx(fn: ((loc: string) => CtxItem[]) | null) { provider = fn; }

let installed = false;
export function installItemUi() {
  if (installed) return; installed = true;
  const box = document.createElement('div'); box.className = 'itip'; document.body.append(box);
  const menu = document.createElement('div'); menu.className = 'ictx'; document.body.append(menu);
  let cur: HTMLElement | null = null;
  addEventListener('pointerover', (e) => {
    const t = (e.target as HTMLElement)?.closest?.('[data-tip]') as HTMLElement | null;
    if (t === cur) return; cur = t;
    if (!t) { box.classList.remove('on'); return; }
    const d = item(t.dataset.tip!); if (!d) return;
    const lines: string[] = [];
    if (d.gun && WEAPONS[d.gun]) { const w = WEAPONS[d.gun]; lines.push(`${w.caliber} · ${w.modes.join('/')} · ${w.rpm} rpm · ${w.mag}-round ${w.perShell ? 'tube' : 'mag'}${w.special ? ' · SPECIAL' : ''}`); }
    if (d.armor?.cls) lines.push(`Armour class ${d.armor.cls}`);
    if (d.slots) lines.push(`${d.slots} slots`);
    if (d.melee) lines.push(`Hits for ${d.melee.dmg} · ${d.melee.time}s swing`);
    if (d.attach) lines.push(`Fits: ${d.attach.guns.map((g) => WEAPONS[g]?.name ?? g).join(', ')}`);
    if (d.cal) lines.push(`Ammo for ${d.cal}`);
    box.innerHTML = `<b>${d.name}</b><small>${d.cat.toUpperCase()} · ${d.kg} kg · $${(+t.dataset.tipv! || d.value).toLocaleString()}${t.dataset.tipf === '1' ? ' · <em>FOUND IN RAID</em>' : ''}${t.dataset.tipi ? ` · insured (${t.dataset.tipi})` : ''}</small>${lines.map((l) => `<span>${l}</span>`).join('')}${d.desc ? `<p>${d.desc}</p>` : ''}`;
    box.classList.add('on');
  });
  addEventListener('pointermove', (e: PointerEvent) => {
    if (!box.classList.contains('on')) return;
    const w = box.offsetWidth, h = box.offsetHeight;
    box.style.transform = `translate(${Math.min(innerWidth - w - 8, e.clientX + 16)}px, ${Math.min(innerHeight - h - 8, e.clientY + 18)}px)`;
  });
  addEventListener('pointerdown', (e) => { box.classList.remove('on'); cur = null; if (!(e.target as HTMLElement).closest?.('.ictx')) menu.classList.remove('on'); }, true);
  addEventListener('contextmenu', (e: MouseEvent) => {
    const t = (e.target as HTMLElement)?.closest?.('[data-loc]') as HTMLElement | null;
    if (!t || !provider || t.classList.contains('empty')) return;
    e.preventDefault();
    const items = provider(t.dataset.loc!); if (!items.length) return;
    menu.innerHTML = items.map(([l], i) => `<button data-i="${i}">${l}</button>`).join('');
    menu.onclick = (ev) => { const b = (ev.target as HTMLElement).closest('button') as HTMLElement | null; if (!b) return; menu.classList.remove('on'); items[+b.dataset.i!][1](); };
    menu.classList.add('on'); box.classList.remove('on');
    menu.style.transform = `translate(${Math.min(innerWidth - 180, e.clientX)}px, ${Math.min(innerHeight - items.length * 30 - 10, e.clientY)}px)`;
  });
}
