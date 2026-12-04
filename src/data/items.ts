// Every item in IRONLINE. Weight in kg, value in $ (what traders pay roughly half of).
// `wear` = the character-system layer id drawn on your sprite when worn.
import type { MedId } from '../sim/medical';
import type { NadeKind } from '../sim/grenade';

export type Cat = 'weapon' | 'ammo' | 'med' | 'nade' | 'helmet' | 'armor' | 'rig' | 'pack' | 'attachment' | 'valuable' | 'task' | 'cash' | 'melee' | 'gear';
export type Trader = 'doyle' | 'mae' | 'ruiz' | 'okafor';
export type AttachSlot = 'optic' | 'muzzle' | 'under' | 'light' | 'laser';
export interface AttachMods { ads?: number; hip?: number; bloom?: number; kick?: number; loud?: number; suppressed?: boolean; adsTime?: number; look?: number; thermal?: boolean; laser?: boolean }

export interface ItemDef {
  id: string; name: string; short?: string; cat: Cat; kg: number; value: number; stack?: number; desc?: string;
  gun?: string;                         // weapon id in WEAPONS
  cal?: string;                         // ammo: calibre it feeds
  med?: MedId; uses?: number;           // meds: uses per item
  nade?: NadeKind;
  melee?: { dmg: number; time: number; reach: number };   // melee weapons
  nv?: 'green' | 'white';               // night vision: carry it, press N
  armor?: { cls: number; head?: boolean };  // armour class 2..6 (helmet if head)
  slots?: number;                       // rig/pack/pockets capacity (stacks)
  wear?: string;                        // sprite layer id
  attach?: { slot: AttachSlot; guns: string[]; mods: AttachMods };
  sold?: { by: Trader; tier: 1 | 2 | 3 };
}

const I: ItemDef[] = [
  // ---- weapons (the sprite layer comes from the gun id)
  { id: 'hx4', name: 'HX-4 Carbine', cat: 'weapon', kg: 3.3, value: 3200, gun: 'hx4', sold: { by: 'doyle', tier: 2 } },
  { id: 'hx4_worn', name: 'HX-4 Carbine (worn)', short: 'HX-4 worn', cat: 'weapon', kg: 3.3, value: 1400, gun: 'hx4', desc: 'Beat-up but it runs.' },
  { id: 'sv47', name: 'SV-47', cat: 'weapon', kg: 3.6, value: 2600, gun: 'sv47', sold: { by: 'doyle', tier: 1 } },
  { id: 'mx9s', name: 'MX9-S', cat: 'weapon', kg: 2.9, value: 2400, gun: 'mx9s', sold: { by: 'doyle', tier: 1 } },
  { id: 'rk74', name: 'RK-74 LMG', cat: 'weapon', kg: 7.9, value: 7800, gun: 'rk74', desc: 'Special weapon: a 100-round belt. Takes your primary AND melee slots. Slow to aim and turn.', sold: { by: 'doyle', tier: 3 } },
  { id: 'k98m', name: 'Kestrel bolt rifle', cat: 'weapon', kg: 4.4, value: 5200, gun: 'k98m', desc: 'Bolt-action 7.62×51. One shot, one kill at long range. Lead moving targets.', sold: { by: 'doyle', tier: 2 } },
  { id: 'sa12', name: 'SA-12 Autoloader', cat: 'weapon', kg: 3.6, value: 2900, gun: 'sa12', desc: 'Semi-auto 12 gauge. Fast follow-ups, shell-by-shell reload. Breaches locks.', sold: { by: 'doyle', tier: 2 } },
  { id: 'r6', name: 'R6 Revolver', cat: 'weapon', kg: 1.1, value: 1300, gun: 'r6', desc: '.357 Magnum sidearm. Hits hard, six shots, loads one at a time.', sold: { by: 'doyle', tier: 1 } },
  { id: 'm12', name: 'Model 12', cat: 'weapon', kg: 3.4, value: 1100, gun: 'm12', sold: { by: 'doyle', tier: 1 } },
  { id: 'warden', name: 'AR-68 Warden', cat: 'weapon', kg: 4.9, value: 5200, gun: 'warden', sold: { by: 'doyle', tier: 3 } },
  { id: 'p19', name: 'P19', cat: 'weapon', kg: 0.8, value: 600, gun: 'p19', sold: { by: 'doyle', tier: 1 } },
  // ---- ammo (boxes; picking them up tops up your mags)
  { id: 'a556', name: '5.56×45 FMJ', short: '5.56', cat: 'ammo', kg: 0.012, value: 2, stack: 120, cal: '5.56×45', sold: { by: 'doyle', tier: 1 } },
  { id: 'a762', name: '7.62×39 FMJ', short: '7.62×39', cat: 'ammo', kg: 0.016, value: 2, stack: 120, cal: '7.62×39', sold: { by: 'doyle', tier: 1 } },
  { id: 'a9', name: '9×19 FMJ', short: '9mm', cat: 'ammo', kg: 0.012, value: 1, stack: 150, cal: '9×19', sold: { by: 'doyle', tier: 1 } },
  { id: 'a12', name: '12 ga 00 buck', short: '12 ga', cat: 'ammo', kg: 0.04, value: 3, stack: 40, cal: '12 ga', sold: { by: 'doyle', tier: 1 } },
  { id: 'a357', name: '.357 Magnum', short: '.357', cat: 'ammo', kg: 0.016, value: 3, stack: 60, cal: '.357', sold: { by: 'doyle', tier: 1 } },
  { id: 'a308', name: '7.62×51 M80', short: '7.62×51', cat: 'ammo', kg: 0.025, value: 5, stack: 80, cal: '7.62×51', sold: { by: 'doyle', tier: 2 } },
  // ---- meds
  { id: 'bandage', name: 'Bandage', cat: 'med', kg: 0.05, value: 60, med: 'bandage', uses: 1, stack: 6, sold: { by: 'mae', tier: 1 } },
  { id: 'painkillers', name: 'Painkillers', cat: 'med', kg: 0.06, value: 120, med: 'painkillers', uses: 4, sold: { by: 'mae', tier: 1 } },
  { id: 'tourniquet', name: 'Tourniquet', cat: 'med', kg: 0.08, value: 180, med: 'tourniquet', uses: 1, stack: 3, sold: { by: 'mae', tier: 1 } },
  { id: 'splint', name: 'Splint', cat: 'med', kg: 0.15, value: 160, med: 'splint', uses: 1, stack: 3, sold: { by: 'mae', tier: 1 } },
  { id: 'surgical', name: 'Surgical kit', cat: 'med', kg: 0.9, value: 900, med: 'surgical', uses: 2, sold: { by: 'mae', tier: 2 } },
  // ---- grenades
  { id: 'frag', name: 'Frag grenade', cat: 'nade', kg: 0.4, value: 350, nade: 'frag', stack: 2, sold: { by: 'doyle', tier: 2 } },
  { id: 'smoke', name: 'Smoke grenade', cat: 'nade', kg: 0.35, value: 200, nade: 'smoke', stack: 2, sold: { by: 'doyle', tier: 1 } },
  { id: 'flash', name: 'Flashbang', cat: 'nade', kg: 0.3, value: 280, nade: 'flash', stack: 2, sold: { by: 'doyle', tier: 2 } },
  // ---- helmets
  { id: 'h_beanie', name: 'Knit beanie', cat: 'helmet', kg: 0.1, value: 30, armor: { cls: 0, head: true }, wear: 'hw_beanie', sold: { by: 'ruiz', tier: 1 } },
  { id: 'h_steel', name: 'Steel helmet', cat: 'helmet', kg: 1.6, value: 450, armor: { cls: 3, head: true }, wear: 'hw_steel', sold: { by: 'okafor', tier: 1 } },
  { id: 'h_highcut', name: 'High-cut helmet', cat: 'helmet', kg: 1.4, value: 1800, armor: { cls: 4, head: true }, wear: 'hw_highcut_2', sold: { by: 'okafor', tier: 2 } },
  // ---- body armour
  { id: 'ar_scrap', name: 'Scrap-plate vest', cat: 'armor', kg: 5.5, value: 380, armor: { cls: 2 }, wear: 'arm_scrap', sold: { by: 'okafor', tier: 1 } },
  { id: 'ar_carrier', name: 'Plate carrier', cat: 'armor', kg: 7.5, value: 2600, armor: { cls: 4 }, wear: 'arm_carrier_2', sold: { by: 'okafor', tier: 2 } },
  { id: 'ar_heavy', name: 'Heavy armor', cat: 'armor', kg: 11, value: 4200, armor: { cls: 5 }, wear: 'arm_heavy_6', sold: { by: 'okafor', tier: 3 } },
  // ---- rigs (quick access) and backpacks (storage)
  { id: 'rig_light', name: 'Light chest rig', cat: 'rig', kg: 0.8, value: 300, slots: 6, wear: 'ch0', sold: { by: 'ruiz', tier: 1 } },
  { id: 'rig_assault', name: 'Assault rig', cat: 'rig', kg: 1.3, value: 1100, slots: 10, wear: 'ch1', sold: { by: 'ruiz', tier: 2 } },
  { id: 'pk_sack', name: 'Loot sack', cat: 'pack', kg: 0.4, value: 90, slots: 8, wear: 'pk_sack', sold: { by: 'ruiz', tier: 1 } },
  { id: 'pk_assault', name: 'Assault pack', cat: 'pack', kg: 1.1, value: 900, slots: 14, wear: 'pk_assault_2', sold: { by: 'ruiz', tier: 2 } },
  { id: 'pk_ruck', name: 'Patrol ruck', cat: 'pack', kg: 1.8, value: 1900, slots: 22, wear: 'pk_ruck_5', sold: { by: 'ruiz', tier: 3 } },
  // ---- attachments (Gunsmith)
  { id: 'o_dot', name: 'Red dot', cat: 'attachment', kg: 0.15, value: 420, attach: { slot: 'optic', guns: ['hx4', 'sv47', 'mx9s', 'm12'], mods: { ads: -0.1, adsTime: -0.03 } }, sold: { by: 'doyle', tier: 1 } },
  { id: 'o_holo', name: 'Holo sight', cat: 'attachment', kg: 0.3, value: 680, attach: { slot: 'optic', guns: ['hx4', 'sv47', 'mx9s'], mods: { ads: -0.15, hip: -0.2 } }, sold: { by: 'doyle', tier: 2 } },
  { id: 'o_lpvo', name: 'LPVO 1–6×', cat: 'attachment', kg: 0.6, value: 1400, attach: { slot: 'optic', guns: ['hx4', 'sv47', 'warden'], mods: { ads: -0.2, adsTime: 0.06, look: 3 } }, sold: { by: 'doyle', tier: 2 } },
  { id: 'm_supp', name: 'Suppressor', cat: 'attachment', kg: 0.5, value: 1600, attach: { slot: 'muzzle', guns: ['hx4', 'sv47', 'warden', 'p19'], mods: { suppressed: true, loud: -0.7, kick: -1 } }, sold: { by: 'doyle', tier: 3 } },
  { id: 'm_brake', name: 'Muzzle brake', cat: 'attachment', kg: 0.15, value: 500, attach: { slot: 'muzzle', guns: ['hx4', 'sv47', 'warden'], mods: { kick: -3, bloom: -0.12, loud: 0.15 } }, sold: { by: 'doyle', tier: 1 } },
  { id: 'u_vfg', name: 'Vertical grip', cat: 'attachment', kg: 0.1, value: 260, attach: { slot: 'under', guns: ['hx4', 'sv47', 'mx9s', 'warden'], mods: { bloom: -0.08, hip: -0.15 } }, sold: { by: 'doyle', tier: 1 } },
  { id: 'o_thermal', name: 'Thermal scope', cat: 'attachment', kg: 0.9, value: 9500, desc: 'White-hot thermal while aiming: people and animals glow through grass, smoke and the dark, but not through walls.', attach: { slot: 'optic', guns: ['hx4', 'sv47', 'warden', 'k98m', 'rk74'], mods: { ads: -0.2, adsTime: 0.1, look: 3, thermal: true } }, sold: { by: 'doyle', tier: 3 } },
  { id: 'x_laser', name: 'Laser module', cat: 'attachment', kg: 0.12, value: 650, desc: 'A visible red laser (K to toggle). Tighter hip-fire, but anyone looking down the beam can see it.', attach: { slot: 'laser', guns: ['hx4', 'sv47', 'mx9s', 'm12', 'warden', 'p19', 'rk74', 'sa12', 'r6', 'k98m'], mods: { hip: -0.5, laser: true } }, sold: { by: 'ruiz', tier: 1 } },
  // ---- melee (0.6.5): V to strike; quiet. A special weapon leaves no room for one.
  { id: 'knife', name: 'Combat knife', cat: 'melee', kg: 0.3, value: 180, melee: { dmg: 55, time: 0.4, reach: 1.3 }, desc: 'Quick and quiet. From behind, on someone who hasn\'t seen you, it\'s a takedown.', sold: { by: 'ruiz', tier: 1 } },
  { id: 'hatchet', name: 'Hatchet', cat: 'melee', kg: 0.9, value: 260, melee: { dmg: 80, time: 0.65, reach: 1.5 }, desc: 'Slower swing, heavier hit. Also good for kicking in locks.', sold: { by: 'ruiz', tier: 1 } },
  // ---- night vision (0.6.5): carry it anywhere in your kit, N to flip it down
  { id: 'nv_g2', name: 'NV goggles (Gen 2)', cat: 'gear', kg: 0.6, value: 3800, nv: 'green', desc: 'Classic green image tube. Bright at night, grainy, narrow view. Flares near lights and muzzle flash.', sold: { by: 'ruiz', tier: 2 } },
  { id: 'nv_wp', name: 'NV goggles (white phosphor)', cat: 'gear', kg: 0.55, value: 8800, nv: 'white', desc: 'Crisp grey-white image with less grain and a wider view.', sold: { by: 'ruiz', tier: 3 } },
  { id: 'lockpick', name: 'Lockpick set', cat: 'gear', kg: 0.05, value: 240, stack: 1, desc: 'Opens a locked door quietly in about 8 s. Moving or shooting stops you.', sold: { by: 'ruiz', tier: 1 } },
  { id: 'l_light', name: 'Weapon light', cat: 'attachment', kg: 0.15, value: 300, attach: { slot: 'light', guns: ['hx4', 'sv47', 'mx9s', 'm12', 'warden', 'p19'], mods: {} }, sold: { by: 'ruiz', tier: 1 } },
  // ---- valuables and barter (sell them)
  { id: 'cash', name: 'Cash', cat: 'cash', kg: 0.001, value: 1, stack: 100000 },
  // ---- game (0.6.5 hunting): carcasses give meat and hides; traders buy them
  { id: 'g_venison', name: 'Venison', cat: 'valuable', kg: 2.0, value: 260, stack: 3, desc: 'Fresh deer meat. Any trader will buy it.' },
  { id: 'g_deerhide', name: 'Deer hide', cat: 'valuable', kg: 3.5, value: 420, desc: 'A whole hide. Heavy, but worth the carry.' },
  { id: 'g_rabbit', name: 'Rabbit meat', cat: 'valuable', kg: 0.8, value: 90, stack: 3, desc: 'A dressed rabbit.' },
  { id: 'g_rabbitpelt', name: 'Rabbit pelt', cat: 'valuable', kg: 0.2, value: 70, stack: 5, desc: 'Soft fur. Light and easy to sell.' },
  { id: 'g_goose', name: 'Goose', cat: 'valuable', kg: 2.5, value: 180, desc: 'A plucked goose.' },
  { id: 'g_feathers', name: 'Feathers', cat: 'valuable', kg: 0.05, value: 35, stack: 10, desc: 'For fletching and pillows.' },
  { id: 'v_ring', name: 'Gold ring', cat: 'valuable', kg: 0.01, value: 650 },
  { id: 'v_watch', name: 'Wristwatch', cat: 'valuable', kg: 0.08, value: 480 },
  { id: 'v_phone', name: 'Dead phone', cat: 'valuable', kg: 0.2, value: 220 },
  { id: 'v_radio', name: 'Handheld radio', cat: 'valuable', kg: 0.4, value: 900 },
  { id: 'v_cigs', name: 'Cigarettes', cat: 'valuable', kg: 0.03, value: 90, stack: 5 },
  { id: 'v_whiskey', name: 'Whiskey', cat: 'valuable', kg: 1.0, value: 300 },
  { id: 'v_tools', name: 'Toolkit', cat: 'valuable', kg: 2.2, value: 520 },
  { id: 'v_battery', name: 'Car battery', cat: 'valuable', kg: 14, value: 700 },
  { id: 'v_intel', name: 'Coalition orders', cat: 'valuable', kg: 0.05, value: 1200, desc: 'Folded orders in Russian and Chinese.' },
  // ---- task items
  { id: 't_meds', name: 'Pharmacy supplies', cat: 'task', kg: 1.2, value: 400, desc: 'Sealed boxes from the back room of Marlow Drug.' },
  { id: 't_nails', name: 'Box of nails', cat: 'task', kg: 2.5, value: 150, desc: 'From the Marlow Hardware storeroom.' },
  { id: 't_fuel', name: 'Fuel can', cat: 'task', kg: 6, value: 350 },
  { id: 't_plugs', name: 'Spark plugs', cat: 'task', kg: 0.3, value: 120, stack: 4 },
];
export const ITEMS: Record<string, ItemDef> = Object.fromEntries(I.map((d) => [d.id, d]));
export const item = (id: string) => ITEMS[id];
export const AMMO_FOR: Record<string, string> = { '5.56×45': 'a556', '7.62×39': 'a762', '9×19': 'a9', '12 ga': 'a12', '7.62×51': 'a308', '.357': 'a357' };
