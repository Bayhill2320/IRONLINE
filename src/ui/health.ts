import { setCtx } from './itemtip';
// The HEALTH tab of the in-raid screen (styled after the approved Inventory design: blurred world behind,
// tabs with an orange underline, quiet cards, 76 px slots). Drag a med onto a body part, then hold the mouse
// on that part to work through each step. Time keeps running; getting hit interrupts the step you're on.
import { el } from './fx';
import { COL, ZONES as FIG, ZoneState } from './hud';
import { inventoryHtml } from './inventory';
import type { Kit } from '../sim/inventory';
import type { Loot } from '../sim/transfer';
import { BLEED, Body, cantTreat, MED, MedId, MEDS, NAMES, Zone, ZONE_HP, ZONES } from '../sim/medical';

export interface Procedure { id: MedId; zone: Zone; step: number; t: number }
export interface InvHooks { move(from: string, to: string): void; quick(from: string): void; takeAll(): void; drop(from: string): void; menu?(loc: string): [string, () => void][] }
interface View { body: Body; meds: Record<MedId, number>; kit: Kit; loot: Loot | null; searching: number | null }

const ICON: Record<MedId, string> = {
  bandage: '<rect x="8" y="14" width="28" height="12" rx="3"/><line x1="16" y1="14" x2="16" y2="26"/><line x1="28" y1="14" x2="28" y2="26"/>',
  painkillers: '<rect x="14" y="8" width="16" height="24" rx="3"/><line x1="14" y1="15" x2="30" y2="15"/>',
  tourniquet: '<rect x="6" y="16" width="32" height="8" rx="2"/><rect x="18" y="11" width="8" height="18" rx="1"/>',
  splint: '<rect x="12" y="6" width="6" height="28" rx="1"/><rect x="26" y="6" width="6" height="28" rx="1"/><line x1="10" y1="14" x2="34" y2="14"/><line x1="10" y1="26" x2="34" y2="26"/>',
  surgical: '<rect x="7" y="10" width="30" height="22" rx="2"/><line x1="22" y1="14" x2="22" y2="28"/><line x1="15" y1="21" x2="29" y2="21"/>',
};

export class HealthMenu {
  root = el('div', 'healthmenu', '');
  open = false; proc: Procedure | null = null; holding = false; private acc = 0; tab: 'inv' | 'health' = 'inv';
  private drag: { id: MedId; ghost: HTMLElement } | null = null; private idrag: { from: string; ghost: HTMLElement } | null = null;
  constructor(parent: HTMLElement, private get: () => View, private done: (p: Procedure) => void, private say: (t: string) => void, private inv: InvHooks) {
    parent.append(this.root);
    this.root.addEventListener('pointerdown', (e) => this.down(e));
    addEventListener('pointermove', this.move); addEventListener('pointerup', this.up);
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  /** Open on a given tab (or toggle). */
  show(tab: 'inv' | 'health') { this.tab = tab; this.toggle(true); }
  toggle(force?: boolean) {
    this.open = force ?? !this.open; this.root.classList.toggle('on', this.open);
    setCtx(this.open && this.inv.menu ? (loc) => { const m = this.inv.menu!(loc); return m.map(([l, f]) => [l, () => { f(); this.render(true); }] as [string, () => void]); } : null); document.getElementById('ui')?.classList.toggle('menu-open', this.open);
    if (!this.open) { this.holding = false; this.endDrag(); } else this.render(true);
  }
  /** Something hurt you: the step you're on starts over. */
  interrupt() { if (this.proc) { this.proc.t = 0; this.holding = false; this.say('Interrupted'); this.render(); } }
  update(dt: number) {
    if (!this.open) return;
    const p = this.proc;
    if (p && this.holding) {
      p.t += dt; const [, need] = MED[p.id].steps[p.step];
      if (p.t >= need) { p.step++; p.t = 0; this.holding = false; if (p.step >= MED[p.id].steps.length) { this.proc = null; this.done(p); } }
    }
    this.acc += dt; if (this.acc > (this.tab === 'inv' ? 0.15 : 0.08)) { this.acc = 0; this.render(); }
  }
  private zoneAt(x: number, y: number): Zone | null {
    const t = document.elementFromPoint(x, y) as HTMLElement | null;
    return (t?.closest('[data-z]') as HTMLElement | null)?.dataset.z as Zone ?? null;
  }
  private down(e: PointerEvent) {
    const tabEl = (e.target as HTMLElement).closest('[data-tab]') as HTMLElement | null;
    if (tabEl) { const t = tabEl.dataset.tab; if (t === 'inv' || t === 'health') { this.tab = t; this.render(true); } else this.say('Map and notes arrive with the full Willamette map'); return; }
    if (this.tab === 'inv') {
      const locEl = (e.target as HTMLElement).closest('[data-loc]') as HTMLElement | null;
      if (!locEl || locEl.classList.contains('empty')) return;
      const loc = locEl.dataset.loc!;
      if (e.button === 2) return;
      if (e.shiftKey || e.ctrlKey) { this.inv.quick(loc); this.render(true); return; }
      const ic = locEl.querySelector('.iv-eqic, .iv-slot') ?? locEl;
      const ghost = el('div', 'hm-ghost iv-ghost', ic.innerHTML); document.body.append(ghost);
      this.idrag = { from: loc, ghost }; this.move(e); e.preventDefault(); return;
    }
    const med = (e.target as HTMLElement).closest('[data-med]') as HTMLElement | null;
    if (med && !this.proc) {
      const id = med.dataset.med as MedId;
      if (!this.get().meds[id]) return this.say(`No ${MED[id].name.toLowerCase()} left`);
      const ghost = el('div', 'hm-ghost', `<svg width="44" height="40" viewBox="0 0 44 40"><g fill="none" stroke="#ECEAE4" stroke-width="1.6">${ICON[id]}</g></svg>`);
      document.body.append(ghost); this.drag = { id, ghost }; this.move(e); e.preventDefault(); return;
    }
    const z = this.zoneAt(e.clientX, e.clientY);
    if (this.proc && z === this.proc.zone) { this.holding = true; e.preventDefault(); this.render(); }
    if ((e.target as HTMLElement).closest('[data-cancel]')) { this.proc = null; this.render(); }
  }
  private move = (e: PointerEvent) => { if (this.idrag) this.idrag.ghost.style.transform = `translate(${e.clientX - 28}px, ${e.clientY - 28}px)`; if (this.drag) this.drag.ghost.style.transform = `translate(${e.clientX - 22}px, ${e.clientY - 20}px)`; };
  private up = (e: PointerEvent) => {
    this.holding = false;
    if (this.idrag) {
      const from = this.idrag.from; this.idrag.ghost.remove(); this.idrag = null;
      const t = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null, to = (t?.closest('[data-loc]') as HTMLElement | null)?.dataset.loc;
      if (to) this.inv.move(from, to); else if (t?.closest('.iv-loot')) this.inv.drop(from);
      this.render(true); return;
    }
    if (!this.drag) return;
    const id = this.drag.id, z = this.zoneAt(e.clientX, e.clientY); this.endDrag();
    if (!z) return;
    const why = cantTreat(this.get().body, id, z);
    if (why) { this.say(why); return; }
    this.proc = { id, zone: z, step: 0, t: 0 }; this.render();
  };
  private endDrag() { this.drag?.ghost.remove(); this.drag = null; this.idrag?.ghost.remove(); this.idrag = null; }
  /** F inside the screen. */
  takeAll() { if (this.open && this.tab === 'inv') { this.inv.takeAll(); this.render(true); } }

  private render(force = false) {
    if (!this.open) return;
    if (this.idrag && !force) return;                     // don't rebuild under a drag
    const v = this.get(), { body: b, meds } = v, p = this.proc;
    const tabs = `<div class="hm-tabs"><span class="${this.tab === 'inv' ? 'on' : ''}" data-tab="inv">INVENTORY</span><span class="${this.tab === 'health' ? 'on' : ''}" data-tab="health">HEALTH</span><span data-tab="map">MAP</span><span data-tab="notes">NOTES</span><em>TAB · CLOSE</em></div>`;
    if (this.tab === 'inv') { this.root.innerHTML = tabs + inventoryHtml(v.kit, v.loot, v.searching); return; }
    const st = (z: Zone): ZoneState => { const f = b.hp[z] / ZONE_HP[z]; return f <= 0 ? 'black' : f < 0.35 ? 'crit' : f < 0.8 ? 'hurt' : 'ok'; };
    const fig = FIG.map(([k, s]) => s.replace('/>', ` data-z="${k}" class="${p?.zone === k ? 'sel' : ''}" fill="${COL[st(k)][0]}" stroke="${p?.zone === k ? '#E8772E' : COL[st(k)][1]}" stroke-width="${p?.zone === k ? 2 : 1}"/>`)).join('');
    const marks = ZONES.map((z) => {
      const bl = b.bleeds.find((x) => x.zone === z), fr = b.fractures.includes(z);
      const tags = [bl ? `<span style="color:${bl.heavy ? '#E0483E' : '#E8772E'}">${bl.heavy ? 'HEAVY BLEED' : 'BLEED'}</span>` : '', fr ? '<span style="color:#E8772E">FRACTURE</span>' : '', b.hp[z] <= 0 ? '<span style="color:#E0483E">BLACKED OUT</span>' : ''].join(' ');
      return `<div class="hm-row" data-z="${z}"><b>${NAMES[z].toUpperCase()}</b><span class="hp">${Math.ceil(b.hp[z])} / ${ZONE_HP[z]}</span>${tags}</div>`;
    }).join('');
    const bc = b.blood < 25 ? '#E0483E' : b.blood < 50 ? '#E8772E' : '#ECEAE4', loss = b.bleeds.reduce((t, x) => t + (x.heavy ? BLEED.heavy : BLEED.light), 0);
    let work = '<div class="hm-hint">Drag a med onto a body part. Then <b>hold the mouse</b> on that part to work.</div>';
    if (p) {
      const steps = MED[p.id].steps, [name, need] = steps[p.step];
      work = `<div class="hm-proc"><small>${MED[p.id].name.toUpperCase()} · ${NAMES[p.zone].toUpperCase()}</small>
        <b>${name}${steps.length > 1 ? ` · step ${p.step + 1} of ${steps.length}` : ''}</b>
        <svg width="64" height="64" viewBox="0 0 64 64"><circle cx="32" cy="32" r="26" fill="none" stroke="rgba(236,234,228,.15)" stroke-width="4"/>
        <circle cx="32" cy="32" r="26" fill="none" stroke="#E8772E" stroke-width="4" stroke-dasharray="${(163 * p.t / need).toFixed(1)} 163" transform="rotate(-90 32 32)"/></svg>
        <span>${this.holding ? 'Working…' : `Hold the mouse on the ${NAMES[p.zone]}`}</span><a data-cancel>Cancel</a></div>`;
    }
    const slots = MEDS.map((m) => `<div class="hm-slot ${meds[m.id] ? '' : 'out'}" data-med="${m.id}" title="${m.name}">
      <svg width="40" height="40" viewBox="0 0 44 40"><g fill="none" stroke="#ECEAE4" stroke-width="1.6" opacity=".85">${ICON[m.id]}</g></svg>
      <i>${meds[m.id]}</i><span>${m.name}${m.key ? ` · ${m.key}` : ''}</span></div>`).join('');
    this.root.innerHTML = `${tabs}
      <div class="hm-body">
        <div class="hm-fig"><svg viewBox="0 0 74 118" width="236" height="377">${fig}</svg>
          <div class="hm-blood"><small>BLOOD</small><b style="color:${bc}">${Math.ceil(b.blood)}%</b><i><u style="width:${b.blood}%;background:${bc}"></u></i>
          <span>${loss ? `Losing ${loss.toFixed(1)}% a second` : b.blood < 100 ? 'Not bleeding · slowly recovering' : 'Not bleeding'}</span></div></div>
        <div class="hm-list"><h3>INJURIES</h3>${marks}${work}</div>
        <div class="hm-meds"><h3>MEDS</h3><div class="hm-grid">${slots}</div>
          <p>Bandages and painkillers also work from the quick keys. Tourniquets, splints and surgery have to be done here. The world doesn't stop while you work.</p></div>
      </div>`;
  }
  destroy() { document.getElementById('ui')?.classList.remove('menu-open'); removeEventListener('pointermove', this.move); removeEventListener('pointerup', this.up); this.endDrag(); this.root.remove(); }
}
