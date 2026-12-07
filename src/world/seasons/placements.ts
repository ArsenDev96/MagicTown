import { SNOWMAN_SPOTS } from '../../../shared/snowmen';
import type { SnowmanPlacement } from './snowmen/InteractiveSnowmen';

/**
 * Where Christmas Town's decorations stand (Phase 3.9). Chosen on the town's real coordinates
 * (metres; the N–S street runs along x = 0, the main street along z = 0, the ring road's outer
 * edge is at x = ±62, z = ±50) and checked by the placement test against buildings, props,
 * trees, roads, the 24 respawn spots and the 46 power-up spots. Heights come from the ground
 * grid when the town loads, so everything stands on the surface below it.
 */

/** Yaw that turns a decoration's local +X (its front) towards the direction (dx, dz). */
export const facing = (dx: number, dz: number) => Math.atan2(-dz, dx);

/**
 * The main Christmas tree: on the open field just north of the ring road, at the end of the
 * N–S street, so it closes the view from the spawn and from the whole street. Field trees at
 * (3.1, -59.9) and (-2.5, -65.6) keep their space.
 */
export const BIG_TREE = { x: -6, z: -59 };

/** Santa's sleigh, parked beside the tree and angled towards the street. */
export const SLEIGH = { x: -15.5, z: -55.5, yaw: facing(0.75, 0.66) };

/**
 * The snowmen's look and facing, by id (Phase 3.9.5: they are interactive; their positions and
 * ids are shared with the server in shared/snowmen.ts, SNOWMAN_SPOTS).
 */
export const SNOWMEN: readonly SnowmanPlacement[] = [
  { yaw: facing(-0.3, 1), style: { hat: 'top', scarf: '#d42436', scarf2: '#ffffff', arms: true } },
  { yaw: facing(0.5, 1), style: { hat: 'santa', scarf: '#2a9d5b', scarf2: '#f4f8fc', arms: true, scale: 0.9 } },
  { yaw: facing(0.4, -1), style: { hat: 'beanie', scarf: '#2f6fdb', scarf2: '#ffffff', arms: true, broom: true } },
  { yaw: facing(-0.3, 1), style: { hat: 'bucket', scarf: '#f0b53a', scarf2: '#d42436', arms: true, scale: 1.1 } },
  { yaw: facing(-1, 0.3), style: { hat: 'top', scarf: '#7b4fd6', scarf2: '#f0b53a', arms: true, scale: 0.95, buttons: 4 } },
  { yaw: facing(0.2, -1), style: { hat: 'santa', scarf: '#d42436', scarf2: '#2a9d5b', arms: false, scale: 0.8 } },
  { yaw: facing(-1, -0.6), style: { hat: 'beanie', scarf: '#d42436', scarf2: '#f4f8fc', arms: true } },
];
if (SNOWMEN.length !== SNOWMAN_SPOTS.length) throw new Error('SNOWMEN and SNOWMAN_SPOTS must match');

/** Small decorated trees: around the main tree, at town entrances and in a few open corners. */
export const SMALL_TREES: { x: number; z: number; h: number; layer?: 'detail' }[] = [
  { x: 9, z: -60.5, h: 2.6 },
  { x: -24, z: -55.5, h: 2.2 },
  { x: -90, z: -8, h: 2.8 },
  { x: -90, z: 8, h: 2.4 },
  { x: 90, z: -8, h: 2.6 },
  { x: 88, z: 9, h: 2.2, layer: 'detail' },
  { x: -66, z: -54, h: 2.4 },
  { x: 66, z: -55, h: 2.4, layer: 'detail' },
  { x: 66, z: 55, h: 2.6 },
  { x: -66, z: 55, h: 2.2, layer: 'detail' },
];

/** Little piles of presents (count) next to trees, snowmen and the sleigh. */
export const GIFT_PILES: { x: number; z: number; n: number; layer?: 'detail' }[] = [
  { x: 10.5, z: -58.8, n: 3 },
  { x: -25.6, z: -54, n: 2 },
  { x: -88.4, z: -6.6, n: 3, layer: 'detail' },
  { x: 88.5, z: -6.4, n: 2, layer: 'detail' },
  { x: 64.6, z: 56.2, n: 3, layer: 'detail' },
  { x: -64.8, z: -52.6, n: 2, layer: 'detail' },
];

export type LightStyle = 'multi' | 'warm' | 'redgreen';

export interface BuildingDecor {
  /** Christmas lights along the eaves (and the gables' rake edges with `outline`). */
  lights?: LightStyle;
  outline?: boolean;
  /** Evergreen garland with bows along the porch roof's front edge. */
  porch?: boolean;
  /** Wreath at the entrance (porch houses) or on a gable wall (barns). */
  wreath?: 'door' | 'gable';
  /** Small pile of presents on the porch. */
  gifts?: boolean;
}

/**
 * Which buildings are decorated and how (keys are the building nodes in town.glb). About two
 * thirds of the town, with three light styles mixed so no street looks repetitive.
 */
export const BUILDINGS: Record<string, BuildingDecor> = {
  house01_1: { lights: 'multi', outline: true, porch: true, wreath: 'door', gifts: true },
  house03_1: { lights: 'redgreen', porch: true, wreath: 'door' },
  barn03_1: { wreath: 'gable' },
  house01_2: { lights: 'warm', porch: true, wreath: 'door' },
  house02_1: { lights: 'multi', outline: true },
  barrack04_1: { lights: 'redgreen' },
  house02_2: { lights: 'multi', outline: true, wreath: 'gable' },
  house01_3: { lights: 'warm', outline: true, porch: true, wreath: 'door', gifts: true },
  barn03_2: { wreath: 'gable' },
  house03_2: { lights: 'multi', porch: true, wreath: 'door' },
  house01_4: { lights: 'redgreen', porch: true, wreath: 'door' },
  house03_3: { lights: 'warm', porch: true, wreath: 'door' },
  barrack01_1: { lights: 'multi' },
  barrack03_1: { lights: 'redgreen' },
  barn03_3: { wreath: 'gable', lights: 'warm' },
  barn01_3: { lights: 'warm' },
  house02_3: { lights: 'redgreen', wreath: 'gable' },
  house01_5: { lights: 'multi', outline: true, porch: true, wreath: 'door', gifts: true },
  house02_4: { lights: 'warm', outline: true },
  house03_4: { lights: 'redgreen', porch: true, wreath: 'door' },
  house01_6: { porch: true, wreath: 'door' },
  house02_5: { lights: 'multi' },
  barn03_4: { wreath: 'gable' },
  house01_7: { lights: 'warm', porch: true, wreath: 'door', gifts: true },
};
