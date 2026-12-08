import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RingGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three';
import { SNOWBALL_POINTS } from '../../shared/snowball-points.ts';
import { SNOWBALLS } from '../../shared/snowballs.ts';
import { snowballGeometry } from '../fx/snowballArt';
import { DecorBuilder, place, rng, type DecorMaterial } from './seasons/decorBatch';
import type { Heightfield } from './Heightfield';

/**
 * Snowball supply points (Phase 3.10): the same 12 spots, interaction radius and function in both
 * looks; only the drawing depends on Winter Mode (a local preference).
 * - Winter: a small stylized snow pile with a stack of snowballs on top, each pile a little
 *   different (seeded by its id, the same on every computer).
 * - Classic: a compact wooden supply crate full of snowballs, with a small blue snowball sign.
 *
 * Static and decorative: no collision (movement is identical in both looks). Each look is one
 * merged, vertex-coloured mesh for all 12 spots (one draw call); switching the look only flips
 * visibility. The only thing that moves is the "you can refill here" ring under the nearest
 * supply in reach, one small mesh.
 */

/** Look of a spot, for tests. */
export type SupplyLook = 'winter' | 'classic';

const SNOW = new Color('#f4f8ff');
const SNOW_SHADE = new Color('#d3dff0');
/** Radius of the "refill here" ring (m): just outside the pile or crate. */
const RING_RADIUS = 0.95;
const WOOD = '#b07a43';
const WOOD_DARK = '#7f5228';
const POST = '#56627a';
const SIGN = '#5b9be0';
const SIGN_RIM = '#ffffff';

const tmpC = new Color();
/** Snow parts use the snow material (a second draw call for the classic crates). */
const SNOW_PART = { mat: 'snow' } as const;
/** Snow shaded by facing: bright on top, a cool blue-grey on the sides and underneath. */
const snowShade = (_c: Vector3, n: Vector3) => tmpC.copy(SNOW_SHADE).lerp(SNOW, Math.min(1, Math.max(0, 0.35 + 0.65 * n.y)));

export class SnowballSupplies {
  readonly object = new Group();
  readonly winter: Group;
  readonly classic: Group;
  /** Ground height of each spot (from the map's ground grid). */
  readonly ground: number[];
  private readonly ring: Mesh;
  private readonly ringMat: MeshBasicMaterial;
  private readonly materials: Material[] = [];
  private winterOn = true;
  triangles = { winter: 0, classic: 0 };

  constructor(heightfield: Heightfield) {
    this.object.name = 'snowball-supplies';
    this.ground = SNOWBALL_POINTS.map((p) => heightfield.sample(p.x, p.z));
    // Wood, post and sign; and snow, which glows a little in the shade like the snowballs themselves.
    const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0, name: 'snowball_supply' });
    const snowMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, emissive: '#b9cdec', emissiveIntensity: 0.2, name: 'snowball_supply_snow' });
    this.materials.push(mat, snowMat);
    const mats = { matte: mat, shiny: mat, glow: mat, snow: snowMat, ornament: mat } as Record<DecorMaterial, Material>;

    const w = new DecorBuilder();
    const c = new DecorBuilder();
    const mound = new IcosahedronGeometry(1, 1);
    const ball = snowballGeometry();
    const box = new BoxGeometry(1, 1, 1);
    const cyl = new CylinderGeometry(1, 1, 1, 8);
    const disc = new CylinderGeometry(1, 1, 1, 14);
    SNOWBALL_POINTS.forEach((p, id) => {
      const y = this.ground[id];
      const r = rng(1000 + id * 7919);
      const yaw = r() * Math.PI * 2;
      this.buildPile(w, mound, ball, p.x, y, p.z, yaw, r);
      this.buildCrate(c, box, cyl, disc, ball, p.x, y, p.z, yaw, r);
    });
    this.triangles = { winter: w.triangles, classic: c.triangles };
    this.winter = this.merge(w, mats, 'winter');
    this.classic = this.merge(c, mats, 'classic');
    mound.dispose(); box.dispose(); cyl.dispose(); disc.dispose();

    // "Refill here" cue: a thin, softly pulsing ring on the ground hugging the supply in reach.
    this.ringMat = new MeshBasicMaterial({ color: '#cfeaff', transparent: true, opacity: 0.5, depthWrite: false, side: DoubleSide, fog: false });
    this.materials.push(this.ringMat);
    this.ring = new Mesh(new RingGeometry(RING_RADIUS - 0.07, RING_RADIUS, 36), this.ringMat);
    this.ring.name = 'snowball-supply-ring';
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.renderOrder = 2;
    this.ring.visible = false;
    this.object.add(this.winter, this.classic, this.ring);
    this.setWinter(true);
  }

  /** Winter: snow mound(s) with a little pyramid of snowballs on top. */
  private buildPile(b: DecorBuilder, mound: BufferGeometry, ball: BufferGeometry, x: number, y: number, z: number, yaw: number, r: () => number): void {
    const s = 0.9 + r() * 0.25;
    // Main mound, sunk into the ground so it reads as a heap, plus a smaller lump beside it.
    b.add(mound, place(x, y - 0.06, z, yaw, 0.72 * s, 0.34 * s, 0.6 * s), snowShade, SNOW_PART);
    const la = yaw + 1.2 + r() * 1.5;
    b.add(mound, place(x + Math.cos(la) * 0.48 * s, y - 0.05, z - Math.sin(la) * 0.48 * s, yaw + 0.7, 0.42 * s, 0.22 * s, 0.38 * s), snowShade, SNOW_PART);
    // Stacked snowballs: 3 below, 2 on them, 1 on top (sometimes one rolled off beside the pile).
    const R = SNOWBALLS.radius * 1.25;
    const top = y - 0.06 + 0.34 * s * 0.92;
    const fx = Math.cos(yaw), fz = -Math.sin(yaw), sx = Math.sin(yaw), sz = Math.cos(yaw);
    const put = (u: number, v: number, h: number, k = 1) =>
      b.add(ball, place(x + fx * u + sx * v, top + h, z + fz * u + sz * v, r() * 6.28, R * k, R * k * 0.96, R * k), snowShade, SNOW_PART);
    put(-0.12, -0.1, R * 0.55); put(0.13, -0.08, R * 0.5); put(0.0, 0.14, R * 0.55);
    put(0.0, -0.02, R * 1.95); put(0.03, 0.05, R * 1.9, 0.95);
    if (r() < 0.6) put(0.02, 0.0, R * 3.3, 0.9);
    if (r() < 0.5) put(0.55 * s, 0.45 * s, R * 0.9 - (top - y), 0.95);
  }

  /** Classic: a wooden crate heaped with snowballs and a round blue sign on a post. */
  private buildCrate(b: DecorBuilder, box: BufferGeometry, cyl: BufferGeometry, disc: BufferGeometry, ball: BufferGeometry, x: number, y: number, z: number, yaw: number, r: () => number): void {
    const W = 0.8, D = 0.56, H = 0.4;
    const fx = Math.cos(yaw), fz = -Math.sin(yaw), sx = Math.sin(yaw), sz = Math.cos(yaw);
    const at = (u: number, v: number) => [x + fx * u + sx * v, z + fz * u + sz * v] as const;
    // Crate: a body and darker planks round the top and bottom, and corner posts.
    b.add(box, place(x, y + H / 2, z, yaw, W, H, D), WOOD);
    for (const h of [0.05, H - 0.04]) {
      b.add(box, place(x, y + h, z, yaw, W + 0.03, 0.07, D + 0.03), WOOD_DARK);
    }
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const [px, pz] = at((u * W) / 2, (v * D) / 2);
      b.add(box, place(px, y + H / 2, pz, yaw, 0.07, H + 0.02, 0.07), WOOD_DARK);
    }
    // Snowballs heaped on top.
    const R = SNOWBALLS.radius * 1.2;
    const spots: [number, number, number][] = [[-0.21, -0.1, 0], [0.04, -0.11, 0], [0.25, 0.02, 0], [-0.2, 0.12, 0], [0.03, 0.12, 0], [-0.06, 0.0, 1]];
    for (const [u, v, row] of spots) {
      const [px, pz] = at(u, v);
      b.add(ball, place(px, y + H + R * 0.55 + row * R * 1.25, pz, r() * 6.28, R, R * 0.95, R), snowShade, SNOW_PART);
    }
    // Sign on a post at one corner: a blue disc with a white snowball face on both sides.
    const [qx, qz] = at(W / 2 + 0.12, -D / 2 - 0.02);
    b.add(cyl, place(qx, y + 0.5, qz, 0, 0.028, 1.0, 0.028), POST);
    const facing = yaw - Math.PI / 2;
    b.add(disc, place(qx, y + 1.08, qz, facing, 0.17, 0.035, 0.17, Math.PI / 2), SIGN);
    for (const side of [1, -1]) {
      const ox = Math.sin(facing) * 0.022 * side, oz = Math.cos(facing) * 0.022 * side;
      b.add(disc, place(qx + ox, y + 1.08, qz + oz, facing, 0.085, 0.012, 0.085, Math.PI / 2), SIGN_RIM);
    }
  }

  private merge(b: DecorBuilder, mats: Record<DecorMaterial, Material>, name: string): Group {
    const { layers } = b.build(mats);
    const g = new Group();
    g.name = `snowball-supplies-${name}`;
    for (const layer of Object.values(layers)) {
      for (const m of [...layer.children]) {
        m.name = `snowball-supply-${name}`;
        m.castShadow = true; // small, static: cheap in the cached shadow map
        g.add(m);
      }
    }
    return g;
  }

  /** Winter Mode on: snow piles; off: supply crates. Same spots and gameplay either way. */
  setWinter(on: boolean): void {
    this.winterOn = on;
    this.winter.visible = on;
    this.classic.visible = !on;
  }

  get look(): SupplyLook {
    return this.winterOn ? 'winter' : 'classic';
  }

  /**
   * The supply point a player at (x, y, z) can refill from (the nearest within reach, feet near its
   * ground), or -1.
   */
  inReach(x: number, y: number, z: number): number {
    let best = -1;
    let bestD: number = SNOWBALLS.supplyReach;
    SNOWBALL_POINTS.forEach((p, id) => {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d <= bestD && Math.abs(y - this.ground[id]) <= SNOWBALLS.supplyRise) {
        best = id;
        bestD = d;
      }
    });
    return best;
  }

  /** Shows the pulsing ring under supply `id` (-1 hides it). `now` in seconds. */
  highlight(id: number, now: number): void {
    this.ring.visible = id >= 0;
    if (id < 0) return;
    const p = SNOWBALL_POINTS[id];
    this.ring.position.set(p.x, this.ground[id] + 0.04, p.z);
    const pulse = 0.5 + 0.5 * Math.sin(now * 4);
    this.ringMat.opacity = 0.3 + 0.35 * pulse;
    this.ring.scale.setScalar(0.96 + 0.06 * pulse);
  }

  /** Centre of supply `id` (feet level), or null. */
  position(id: number): { x: number; y: number; z: number } | null {
    const p = SNOWBALL_POINTS[id];
    return p ? { x: p.x, y: this.ground[id], z: p.z } : null;
  }

  describe(): { count: number; look: SupplyLook; winterVisible: boolean; classicVisible: boolean; triangles: { winter: number; classic: number }; ring: boolean } {
    return { count: SNOWBALL_POINTS.length, look: this.look, winterVisible: this.winter.visible, classicVisible: this.classic.visible, triangles: this.triangles, ring: this.ring.visible };
  }
}
