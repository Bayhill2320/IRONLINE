// Where you can loot in Marlow (metres). Car trunks and the dumpster come from the map's colliders.
import type { LootKind } from '../sim/economy';
export const LOOT_SPOTS: { x: number; y: number; kind: LootKind; name: string }[] = [
  // Ray's Diner
  { x: 38.2, y: 27.9, kind: 'register', name: 'Diner register' },
  { x: 31.0, y: 25.9, kind: 'drawer', name: 'Kitchen drawers' },
  { x: 42.6, y: 25.9, kind: 'drawer', name: 'Kitchen shelf' },
  // Marlow Hardware
  { x: 19.8, y: 28.0, kind: 'register', name: 'Hardware register' },
  { x: 8.5, y: 26.7, kind: 'shelf_hw', name: 'Aisle shelf' },
  { x: 10.9, y: 26.7, kind: 'shelf_hw', name: 'Aisle shelf' },
  { x: 13.3, y: 26.7, kind: 'shelf_hw', name: 'Aisle shelf' },
  { x: 19.4, y: 25.3, kind: 'shelf_hw', name: 'Wall shelving' },
  { x: 7.8, y: 21.6, kind: 'store_hw', name: 'Storeroom pallet' },
  { x: 10.8, y: 21.6, kind: 'store_hw', name: 'Storeroom pallet' },
  { x: 15.6, y: 23.0, kind: 'store_hw', name: 'Storeroom crates' },
  // Marlow Drug
  { x: 61.0, y: 28.3, kind: 'register', name: 'Drug store register' },
  { x: 54.0, y: 26.6, kind: 'shelf_drug', name: 'Pharmacy aisle' },
  { x: 54.0, y: 28.6, kind: 'shelf_drug', name: 'Pharmacy aisle' },
  { x: 49.2, y: 28.2, kind: 'shelf_drug', name: 'Wall shelf' },
  { x: 56.0, y: 24.5, kind: 'shelf_drug', name: 'Pharmacy counter' },
  { x: 52.0, y: 21.8, kind: 'back_drug', name: 'Back room stock' },
  { x: 58.0, y: 21.8, kind: 'back_drug', name: 'Back room stock' },
];
