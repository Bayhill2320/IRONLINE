import { lookOf } from '../data/weapons';
import { ACT, FULL, LEGS, LEGX, UPPER } from './rig';
// Builds a character's animation sheets at runtime from per-item layers, so whatever you (or an enemy) wear shows up.
import Phaser from 'phaser';
import { item } from '../data/items';
import type { Kit, Stack } from '../sim/inventory';

export const LAYERS = ['skin1', 'skin0', 'boot1', 'boot0', 'pants_2', 'pants_6', 'shirt_2', 'jacket_6', 'glove_2', 'glove_0',
  'hw_beanie', 'hw_steel', 'hw_highcut_2', 'mt_headset', 'arm_scrap', 'arm_carrier_2', 'arm_heavy_6', 'ch0', 'ch1', 'ch3',
  'pk_sack', 'pk_assault_2', 'pk_ruck_5',
  // Militia and Drifter looks (0.6)
  'pants_0', 'pants_4', 'pants_11', 'pants_2', 'jacket_0', 'jacket_4', 'jacket_11', 'jacket_2', 'cbot0', 'cbot4', 'ctop1', 'ctop2', 'ctop3', 'ctop4', 'ctop9',
  'hw_boonie_0', 'hw_boonie_11', 'hw_ballcap_11', 'hw_ballcap_13', 'hw_hood', 'fg3', 'fg4', 'ch2', 'arm_carrier_11', 'arm_rig_11', 'skin2', 'skin3', 'wpn_hx4', 'wpn_sv47', 'wpn_mx9s', 'wpn_m12', 'wpn_warden', 'wpn_p19',
  // 0.6.8: own art for the new guns, night-vision goggles (up / down) and hand-held props (knife, hatchet, picks, radio, mag)
  'wpn_rk74', 'wpn_kestrel', 'wpn_sa12', 'wpn_r6', 'nvu', 'nvd', 'props'];
const S = 160, COLS = 18;
/** Layer sheets are 18 x 7 frames: 0 upper, 1 legs, 2 whole-body, 3-5 actions, 6 extra legs (see tools/anim.py). */
export const SHEET_W = S * COLS, SHEET_H = S * 7;
/** The gun layer for a gun id: its own art when there is some, otherwise the gun it borrows. */
export const gunLayer = (gun: string) => (LAYERS.includes(`wpn_${gun}`) ? `wpn_${gun}` : `wpn_${lookOf(gun)}`);
const RIG_LAYERS: Record<string, string[]> = { rig_light: ['ch0'], rig_assault: ['ch1', 'ch3'] };

export function preloadLayers(scene: Phaser.Scene, base: string) {
  for (const l of LAYERS) scene.load.image(`L_${l}`, `${base}img/wear/${l}.png`);
}

/** Layer ids in drawing order for a body type and the gear on it. */
export function layersFor(body: 'op' | 'co', equip: Partial<Record<string, Stack | undefined>>, gun: string | null, extra: { nv?: 'nvu' | 'nvd' | null; props?: boolean } = {}): string[] {
  const [skin, boot, pants, top, glove] = body === 'op' ? ['skin1', 'boot1', 'pants_2', 'shirt_2', 'glove_2'] : ['skin0', 'boot0', 'pants_6', 'jacket_6', 'glove_0'];
  const w = (s?: Stack) => (s ? item(s.id)?.wear : undefined);
  const out = [skin, boot, pants, top];
  const ar = w(equip.armor); if (ar) out.push(ar);
  if (equip.rig) out.push(...(RIG_LAYERS[equip.rig.id] ?? []));
  const pk = w(equip.pack); if (pk) out.push(pk);
  if (gun) out.push(gunLayer(gun));
  if (extra.props) out.push('props');
  out.push(glove);
  const hw = w(equip.helmet); if (hw) { out.push(hw); if (hw === 'hw_highcut_2') out.push('mt_headset'); }
  if (extra.nv) out.push(extra.nv);
  return out.filter((l) => LAYERS.includes(l));
}

/** Compose `${key}_up`, `${key}_legs`, `${key}_full`, `${key}_prone`, `${key}_dead` textures from layers.
 *  `actions` adds the 0.6.8 action frames (only the player needs them: they cost ~8 MB of canvas). */
export function composeSheets(scene: Phaser.Scene, key: string, layers: string[], actions = false) {
  const T = scene.textures;
  const make = (name: string, w: number, h: number, blits: [number, number, number, number][], frames: [string, number, number][]) => {
    if (T.exists(name)) T.remove(name);
    const tex = T.createCanvas(name, w, h)!, ctx = tex.getContext();
    ctx.imageSmoothingEnabled = false;
    for (const l of layers) {
      const src = T.get(`L_${l}`).getSourceImage() as HTMLImageElement;
      const tall = (src.height ?? 0) >= SHEET_H;       // an old 480 px sheet has no rows past 2
      for (const [sx, sy, dx, dy] of blits) if (tall || sy < 3 * S) ctx.drawImage(src, sx, sy, Math.min(w, SHEET_W), S, dx, dy, Math.min(w, SHEET_W), S);
    }
    for (const [f, x, y] of frames) tex.add(f, 0, x, y, S, S);
    tex.refresh();
  };
  const upF: [string, number, number][] = UPPER.map((n, i) => [n, i * S, 0]);
  const legF: [string, number, number][] = LEGS.map((n, i) => [n, i * S, 0]);
  if (actions) {
    ACT.forEach((n, k) => upF.push([n, (k % COLS) * S, (1 + Math.floor(k / COLS)) * S]));
    LEGX.forEach((n, i) => legF.push([n, i * S, S]));
    make(`${key}_up`, SHEET_W, 4 * S, [[0, 0, 0, 0], [0, 3 * S, 0, S], [0, 4 * S, 0, 2 * S], [0, 5 * S, 0, 3 * S]], upF);
    make(`${key}_legs`, SHEET_W, 2 * S, [[0, S, 0, 0], [0, 6 * S, 0, S]], legF);
  } else {
    make(`${key}_up`, S * UPPER.length, S, [[0, 0, 0, 0]], upF);
    make(`${key}_legs`, SHEET_W, S, [[0, S, 0, 0]], legF);
  }
  make(`${key}_full`, S * FULL.length, S, [[0, 2 * S, 0, 0]], FULL.map((n, i) => [n, i * S, 0]));
  make(`${key}_prone`, S, S, [[0, 2 * S, 0, 0]], []);
  make(`${key}_dead`, S, S, [[S, 2 * S, 0, 0]], []);
}

/** The gun drawn in hand: whichever weapon slot is active. */
export function kitGun(k: Kit, slot: 0 | 1): string | null {
  const s = slot === 0 ? k.equip.primary : k.equip.pistol;
  return s ? item(s.id).gun ?? null : null;
}
