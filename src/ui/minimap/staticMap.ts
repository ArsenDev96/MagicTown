/**
 * The mini-map's picture of the town (Phase 3.16.7), drawn once at load time from geometry the game
 * already has, never from the 3D scene: roads from the surface map (the asphalt nodes), buildings and
 * larger structures from the collision boxes, and the walkable boundary. The result is one canvas that
 * the compact and the full map crop and scale; nothing here runs per frame.
 */
import type { CollisionWorld, BoxCollider } from '../../world/CollisionWorld';
import type { SurfaceMap } from '../../world/SurfaceMap';

/** Pixels per metre of the picture (the compact map is about 2–3.5 px/m on screen). */
export const BASE_SCALE = 3;
/** Margin around the town (m): the compact map can be centred on a player at the very edge. */
export const BASE_PAD = 50;
/** Non-building solids smaller than this (m², footprint) are left out: fences, props, lamps. */
const MIN_STRUCTURE_AREA = 12;
/** Buildings at least this big (m², footprint) are "major structures", drawn brighter. */
const MAJOR_AREA = 90;

export interface MapBounds { minX: number; minZ: number; maxX: number; maxZ: number }

export interface StaticMap {
  canvas: HTMLCanvasElement;
  /** Origin of the picture (world x, z of its top-left corner) and its scale (px/m). */
  originX: number;
  originZ: number;
  scale: number;
  /** The town's ground, and the walkable area inside it. */
  ground: MapBounds;
  walk: MapBounds;
  /** What there is to see (roads and buildings), for fitting the full map. */
  content: MapBounds;
  stats: { buildings: number; major: number; structures: number; roadRuns: number; ms: number };
}

const COLORS = {
  ground: 'rgba(52, 74, 96, 0.72)',
  road: 'rgba(158, 178, 206, 0.46)',
  roadEdge: 'rgba(210, 224, 245, 0.10)',
  building: 'rgba(214, 226, 248, 0.40)',
  buildingEdge: 'rgba(236, 244, 255, 0.70)',
  major: 'rgba(240, 246, 255, 0.58)',
  structure: 'rgba(200, 214, 238, 0.22)',
  boundary: 'rgba(255, 255, 255, 0.30)',
};

function box(g: CanvasRenderingContext2D, b: BoxCollider, ox: number, oz: number, s: number): void {
  // Local +x is (cos, sin) in world XZ, local +z is (-sin, cos).
  const ax = b.cos * b.hx, az = b.sin * b.hx;
  const bx = -b.sin * b.hz, bz = b.cos * b.hz;
  g.beginPath();
  g.moveTo((b.cx + ax + bx - ox) * s, (b.cz + az + bz - oz) * s);
  g.lineTo((b.cx - ax + bx - ox) * s, (b.cz - az + bz - oz) * s);
  g.lineTo((b.cx - ax - bx - ox) * s, (b.cz - az - bz - oz) * s);
  g.lineTo((b.cx + ax - bx - ox) * s, (b.cz + az - bz - oz) * s);
  g.closePath();
}

/** Draws the town's picture. `ground` is the heightfield's extent (the whole ground plane). */
export function buildStaticMap(collision: CollisionWorld, surfaces: SurfaceMap, ground: MapBounds): StaticMap {
  const t0 = performance.now();
  const s = BASE_SCALE;
  const ox = ground.minX - BASE_PAD, oz = ground.minZ - BASE_PAD;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil((ground.maxX - ground.minX + BASE_PAD * 2) * s);
  canvas.height = Math.ceil((ground.maxZ - ground.minZ + BASE_PAD * 2) * s);
  const g = canvas.getContext('2d')!;
  const content: MapBounds = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
  const grow = (x0: number, z0: number, x1: number, z1: number): void => {
    content.minX = Math.min(content.minX, x0); content.minZ = Math.min(content.minZ, z0);
    content.maxX = Math.max(content.maxX, x1); content.maxZ = Math.max(content.maxZ, z1);
  };

  // The ground plane.
  g.fillStyle = COLORS.ground;
  g.fillRect((ground.minX - ox) * s, (ground.minZ - oz) * s, (ground.maxX - ground.minX) * s, (ground.maxZ - ground.minZ) * s);

  // Roads: asphalt nodes of the surface map, sampled every metre and drawn as horizontal runs.
  const step = 1;
  let runs = 0;
  g.fillStyle = COLORS.road;
  for (let z = ground.minZ; z < ground.maxZ; z += step) {
    let start = NaN;
    for (let x = ground.minX; x <= ground.maxX + step; x += step) {
      const road = x <= ground.maxX && surfaces.at(x, z) === 'asphalt';
      if (road && Number.isNaN(start)) start = x;
      if (!road && !Number.isNaN(start)) {
        g.fillRect((start - step / 2 - ox) * s, (z - step / 2 - oz) * s, (x - start) * s, step * s);
        start = NaN;
        grow(start, z, x, z + step);
        runs++;
      }
    }
  }

  // Buildings (houses, barns: the collision world's roofed boxes) and other large solid structures.
  let buildings = 0, major = 0, structures = 0;
  g.lineJoin = 'round';
  g.lineWidth = 1.2;
  for (const c of collision.colliders) {
    if (c.kind !== 'box' || c.surface) continue;
    const area = 4 * c.hx * c.hz;
    if (c.roof) {
      const big = area >= MAJOR_AREA;
      box(g, c, ox, oz, s);
      g.fillStyle = big ? COLORS.major : COLORS.building;
      g.fill();
      g.strokeStyle = COLORS.buildingEdge;
      g.stroke();
      buildings++;
      if (big) major++;
      const ext = Math.hypot(c.hx, c.hz);
      grow(c.cx - ext, c.cz - ext, c.cx + ext, c.cz + ext);
    } else if (area >= MIN_STRUCTURE_AREA) {
      box(g, c, ox, oz, s);
      g.fillStyle = COLORS.structure;
      g.fill();
      structures++;
    }
  }

  // The edge of the walkable town.
  const b = collision.bounds;
  g.setLineDash([6, 5]);
  g.lineWidth = 1.5;
  g.strokeStyle = COLORS.boundary;
  g.strokeRect((b.minX - ox) * s, (b.minZ - oz) * s, (b.maxX - b.minX) * s, (b.maxZ - b.minZ) * s);
  g.setLineDash([]);

  return {
    canvas, originX: ox, originZ: oz, scale: s,
    content: Number.isFinite(content.minX) ? content : { ...ground },
    ground: { ...ground }, walk: { minX: b.minX, minZ: b.minZ, maxX: b.maxX, maxZ: b.maxZ },
    stats: { buildings, major, structures, roadRuns: runs, ms: performance.now() - t0 },
  };
}
