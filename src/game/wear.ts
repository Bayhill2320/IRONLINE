import { lookOf } from '../data/weapons';
// Builds a character's animation sheets at runtime from per-item layers, so whatever you (or an enemy) wear shows up.
import Phaser from 'phaser';
import { item } from '../data/items';
import type { Kit, Stack } from '../sim/inventory';

export const LAYERS = ['skin1', 'skin0', 'boot1', 'boot0', 'pants_2', 'pants_6', 'shirt_2', 'jacket_6', 'glove_2', 'glove_0',
  'hw_beanie', 'hw_steel', 'hw_highcut_2', 'mt_headset', 'arm_scrap', 'arm_carrier_2', 'arm_heavy_6', 'ch0', 'ch1', 'ch3',
  'pk_sack', 'pk_assault_2', 'pk_ruck_5',
  // Militia and Drifter looks (0.6)
  'pants_0', 'pants_4', 'pants_11', 'pants_2', 'jacket_0', 'jacket_4', 'jacket_11', 'jacket_2', 'cbot0', 'cbot4', 'ctop1', 'ctop2', 'ctop3', 'ctop4', 'ctop9',
  'hw_boonie_0', 'hw_boonie_11', 'hw_ballcap_11', 'hw_ballcap_13', 'hw_hood', 'fg3', 'fg4', 'ch2', 'arm_carrier_11', 'arm_rig_11', 'skin2', 'skin3', 'wpn_hx4', 'wpn_sv47', 'wpn_mx9s', 'wpn_m12', 'wpn_warden', 'wpn_p19'];
const S = 160, UP = 15, LEGS = 18;
const RIG_LAYERS: Record<string, string[]> = { rig_light: ['ch0'], rig_assault: ['ch1', 'ch3'] };

export function preloadLayers(scene: Phaser.Scene, base: string) {
  for (const l of LAYERS) scene.load.image(`L_${l}`, `${base}img/wear/${l}.png`);
}

/** Layer ids in drawing order for a body type and the gear on it. */
export function layersFor(body: 'op' | 'co', equip: Partial<Record<string, Stack | undefined>>, gun: string | null): string[] {
  const [skin, boot, pants, top, glove] = body === 'op' ? ['skin1', 'boot1', 'pants_2', 'shirt_2', 'glove_2'] : ['skin0', 'boot0', 'pants_6', 'jacket_6', 'glove_0'];
  const w = (s?: Stack) => (s ? item(s.id)?.wear : undefined);
  const out = [skin, boot, pants, top];
  const ar = w(equip.armor); if (ar) out.push(ar);
  if (equip.rig) out.push(...(RIG_LAYERS[equip.rig.id] ?? []));
  const pk = w(equip.pack); if (pk) out.push(pk);
  if (gun) out.push(`wpn_${lookOf(gun)}`);
  out.push(glove);
  const hw = w(equip.helmet); if (hw) { out.push(hw); if (hw === 'hw_highcut_2') out.push('mt_headset'); }
  return out.filter((l) => LAYERS.includes(l));
}

/** Compose `${key}_up`, `${key}_legs`, `${key}_prone`, `${key}_dead` textures from layers. */
export function composeSheets(scene: Phaser.Scene, key: string, layers: string[]) {
  const T = scene.textures;
  const make = (name: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D, img: CanvasImageSource) => void, frames: number) => {
    if (T.exists(name)) T.remove(name);
    const tex = T.createCanvas(name, w, h)!, ctx = tex.getContext();
    ctx.imageSmoothingEnabled = false;
    for (const l of layers) { const src = T.get(`L_${l}`).getSourceImage() as CanvasImageSource; draw(ctx, src); }
    for (let i = 0; i < frames; i++) tex.add(i, 0, i * S, 0, S, S);
    tex.refresh();
  };
  make(`${key}_up`, S * UP, S, (c, i) => c.drawImage(i, 0, 0, S * UP, S, 0, 0, S * UP, S), UP);
  make(`${key}_legs`, S * LEGS, S, (c, i) => c.drawImage(i, 0, S, S * LEGS, S, 0, 0, S * LEGS, S), LEGS);
  make(`${key}_prone`, S, S, (c, i) => c.drawImage(i, 0, 2 * S, S, S, 0, 0, S, S), 1);
  make(`${key}_dead`, S, S, (c, i) => c.drawImage(i, S, 2 * S, S, S, 0, 0, S, S), 1);
}

/** The gun drawn in hand: whichever weapon slot is active. */
export function kitGun(k: Kit, slot: 0 | 1): string | null {
  const s = slot === 0 ? k.equip.primary : k.equip.pistol;
  return s ? item(s.id).gun ?? null : null;
}
