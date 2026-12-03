// Trader tasks: a few simple jobs each, for reputation, cash and unlocks.
import type { Trader } from './items';

export type TaskKind = 'fetch' | 'kill' | 'extract';
export interface TaskDef { id: string; by: Trader; title: string; brief: string; kind: TaskKind; item?: string; n: number; at?: string; reward: { cash: number; rep: number; item?: [string, number] }; needs?: string }

export const TASKS: TaskDef[] = [
  { id: 'doyle1', by: 'doyle', title: 'Range Day', brief: 'The Coalition left a squad on Main Street. Take three of them off the board.', kind: 'kill', n: 3, reward: { cash: 2500, rep: 80, item: ['a556', 120] } },
  { id: 'doyle2', by: 'doyle', title: 'Paper Trail', brief: 'They carry orders. Bring me two sets and I\'ll know where they\'re moving next.', kind: 'fetch', item: 'v_intel', n: 2, reward: { cash: 4000, rep: 120 }, needs: 'doyle1' },
  { id: 'mae1', by: 'mae', title: 'Pharmacy Run', brief: 'Marlow Drug still has sealed stock in the back room. Bring me three boxes.', kind: 'fetch', item: 't_meds', n: 3, reward: { cash: 1800, rep: 90, item: ['surgical', 1] } },
  { id: 'mae2', by: 'mae', title: 'Walk It Off', brief: 'Get out of Marlow alive. That\'s it. Do it twice.', kind: 'extract', n: 2, reward: { cash: 1200, rep: 70, item: ['painkillers', 1] }, needs: 'mae1' },
  { id: 'ruiz1', by: 'ruiz', title: 'Running on Fumes', brief: 'Cars on Main Street still have fuel cans in the trunks. Two, please.', kind: 'fetch', item: 't_fuel', n: 2, reward: { cash: 1500, rep: 80, item: ['rig_assault', 1] } },
  { id: 'ruiz2', by: 'ruiz', title: 'Spark', brief: 'Spark plugs. Four of them. Any car will do.', kind: 'fetch', item: 't_plugs', n: 4, reward: { cash: 1600, rep: 90 }, needs: 'ruiz1' },
  { id: 'okafor1', by: 'okafor', title: 'Hardware', brief: 'The hardware store storeroom had nails by the crate. Bring four boxes.', kind: 'fetch', item: 't_nails', n: 4, reward: { cash: 1400, rep: 80 } },
  { id: 'okafor2', by: 'okafor', title: 'Oak Street', brief: 'I need to know the south road is passable. Get out by Oak Street.', kind: 'extract', at: 'EXTRACT · OAK STREET SOUTH', n: 1, reward: { cash: 2000, rep: 100, item: ['h_steel', 1] }, needs: 'okafor1' },
];
export const TRADERS: Record<Trader, { name: string; role: string; line: string }> = {
  doyle: { name: 'Doyle', role: 'Arms', line: 'Guns, ammo and grenades. Cash only, no questions.' },
  mae: { name: 'Mae', role: 'Medical', line: 'Patches people up. Buys anything sterile.' },
  ruiz: { name: 'Ruiz', role: 'Mechanic', line: 'Rigs, packs, lights. Wants parts and fuel.' },
  okafor: { name: 'Okafor', role: 'Construction', line: 'Helmets, plates and stash shelving.' },
};
