// A character drawn in two layers, like the approved animation sheet:
// legs (pants + boots) turn toward where they walk; the upper body turns toward where they aim.
// Recoil kick, lean, sway and the hit shove are added here in code.
import Phaser from 'phaser';

export const LEGS = ['stand', 'walk0', 'walk1', 'walk2', 'walk3', 'walk4', 'walk5', 'run0', 'run1', 'run2', 'run3', 'run4', 'run5', 'crouch', 'cwalk0', 'cwalk1', 'cwalk2', 'cwalk3'];
export const UPPER = ['idle', 'crouch', 'rl1', 'rl2', 'rl3', 'rl4', 'rl5', 'rl6', 'th1', 'th2', 'th3', 'med1', 'med2', 'door', 'flinch'] as const;
// 0.6.8 action frames (tools/anim.py ACT_NAMES, sheet rows 3-5); only the player's sheets carry them.
export const ACT = ['knife1', 'knife2', 'knife3', 'knife4', 'hatchet1', 'hatchet2', 'hatchet3', 'hatchet4', 'butt1', 'butt2', 'butt3',
  'kick1', 'kick2', 'kick3', 'wall1', 'wall2', 'wall3', 'nv1', 'nv2', 'nv3', 'nv4', 'swap1', 'swap2', 'swap3',
  'pump1', 'pump2', 'pump3', 'bolt1', 'bolt2', 'bolt3', 'mode1', 'mode2', 'magchk1', 'magchk2', 'magchk3', 'half',
  'search1', 'search2', 'search3', 'search4', 'pick1', 'pick2', 'pick3', 'radio1', 'radio2', 'wave1', 'wave2'] as const;
/** Whole-body frames (sheet row 2), drawn like prone: rotated to face straight along the aim. */
export const FULL = ['prone', 'dead', 'clamber1', 'clamber2', 'clamber3', 'clamber4', 'down1', 'down2', 'down3'] as const;
/** Extra leg frames (sheet row 6). */
export const LEGX = ['kickleg1', 'kickleg2', 'kickleg3', 'halfleg'] as const;
export type UpperFrame = typeof UPPER[number] | typeof ACT[number];
export type FullFrame = typeof FULL[number];
const PPM = 96, FWD = 40 * Math.PI / 180;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export interface RigState {
  x: number; y: number;            // metres (torso)
  facing: number;                   // aim direction (rad)
  vx: number; vy: number;           // m/s
  stance: 'stand' | 'crouch' | 'prone';
  running: boolean;
  upper: UpperFrame;
  kick: number;                     // px pushed back along the aim (recoil / reload jolt)
  roll: number;                     // extra rotation (lean, recoil twist, hit shove)
  bob: number;                      // px
  full?: FullFrame | null;          // a whole-body frame (clamber, going prone) instead of legs + upper
  fullAng?: number;                 // which way that frame faces (default: facing)
  legFrame?: string | null;         // override the legs frame (door kick, half-crouch)
}

export class Rig {
  legs: Phaser.GameObjects.Image; up: Phaser.GameObjects.Image;
  private phase = 0; private legAng = 0; private dead = false;
  fullKey: string;
  constructor(private scene: Phaser.Scene, public legsKey: string, public upKey: string, public proneKey: string, depth: number) {
    this.fullKey = proneKey.replace(/_prone$/, '_full');
    this.legs = scene.add.image(0, 0, legsKey, 'stand').setDepth(depth - 0.1);
    this.up = scene.add.image(0, 0, upKey, 'idle').setDepth(depth);
  }
  setUpper(key: string) { this.upKey = key; }
  setProne(key: string) { this.proneKey = key; }
  setDepth(d: number) { this.legs.setDepth(d - 0.1); this.up.setDepth(d); return this; }
  setAlpha(a: number) { this.legs.setAlpha(a); this.up.setAlpha(a); return this; }
  /** Swap to a single dead pose (no legs layer). */
  kill(key: string, x: number, y: number, ang: number) {
    this.dead = true; this.legs.setVisible(false);
    this.up.setTexture(key).setPosition(x * PPM, y * PPM).setRotation(ang - FWD);
  }
  update(s: RigState, dt: number) {
    if (this.dead) return;
    const speed = Math.hypot(s.vx, s.vy);
    if (s.full && this.scene.textures.get(this.fullKey).has(s.full)) {
      this.legs.setVisible(false);
      const a = s.fullAng ?? s.facing;
      this.up.setTexture(this.fullKey, s.full).setPosition(s.x * PPM - Math.cos(a) * s.kick, s.y * PPM + s.bob - Math.sin(a) * s.kick).setRotation(a + s.roll);
      return;
    }
    if (s.stance === 'prone') {
      this.legs.setVisible(false);
      this.up.setTexture(this.proneKey).setPosition(s.x * PPM - Math.cos(s.facing) * s.kick, s.y * PPM - Math.sin(s.facing) * s.kick).setRotation(s.facing + s.roll);
      return;
    }
    this.legs.setVisible(true);
    // legs: face the way you're walking; if that's behind you, walk backwards instead of twisting round
    const chest = s.facing - FWD;
    let want = chest, dir = 1;
    if (speed > 0.15) {
      want = Math.atan2(s.vy, s.vx);
      if (Math.abs(wrap(want - chest)) > 1.9) { want += Math.PI; dir = -1; }
    }
    this.legAng += wrap(want - this.legAng) * Math.min(1, dt * 10);
    const stride = s.stance === 'crouch' ? 0.9 : s.running ? 2.7 : 1.6;     // metres per full cycle
    this.phase = (this.phase + dir * speed * dt / stride + 1000) % 1;
    let lf = 'stand';
    if (s.stance === 'crouch') lf = speed > 0.15 ? `cwalk${Math.floor(this.phase * 4) % 4}` : 'crouch';
    else if (speed > 0.15) lf = `${s.running ? 'run' : 'walk'}${Math.floor(this.phase * 6) % 6}`;
    // torso point in the upper sheet sits 10 px behind the frame centre
    const rot = s.facing - FWD + s.roll, tx = s.x * PPM, ty = s.y * PPM + s.bob;
    const kx = -Math.cos(s.facing) * s.kick, ky = -Math.sin(s.facing) * s.kick;
    if (s.legFrame && this.scene.textures.get(this.legsKey).has(s.legFrame)) lf = s.legFrame;
    this.legs.setTexture(this.legsKey, lf).setPosition(tx, ty).setRotation(this.legAng);
    const ox = Math.cos(rot) * 10, oy = Math.sin(rot) * 10;   // move the frame so its torso lands on (tx, ty)
    let uf: string = s.stance === 'crouch' && s.upper === 'idle' ? 'crouch' : s.upper;
    if (!this.scene.textures.get(this.upKey).has(uf)) uf = 'idle';
    this.up.setTexture(this.upKey, uf).setPosition(tx + ox + kx, ty + oy + ky).setRotation(rot);
  }
  destroy() { this.legs.destroy(); this.up.destroy(); }
}

/** Which reload frame to show for a given fraction (0 → 1) of the reload. */
export function reloadFrame(k: number, shells = false): UpperFrame {
  if (shells) return (Math.floor(k * 8) % 2 ? 'rl3' : 'rl4');
  const seq: UpperFrame[] = ['rl1', 'rl2', 'rl2', 'rl3', 'rl4', 'rl5', 'rl6'];
  return seq[Math.min(seq.length - 1, Math.floor(k * seq.length))];
}
