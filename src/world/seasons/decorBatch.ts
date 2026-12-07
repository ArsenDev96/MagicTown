import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Matrix4,
  Mesh,
  Vector3,
  type ColorRepresentation,
  type Material,
} from 'three';

/**
 * Static batching for procedural decorations (Phase 3.9).
 *
 * Every decoration part (a cone, a bulb, a ribbon...) is baked into world space with flat
 * normals and a per-vertex colour, then merged with all other parts that share its material,
 * detail layer and area (the town, the Christmas-tree plaza north of it, or the outer field). The
 * result is a handful of plain meshes (one draw call each, culled per area), all static: no
 * per-frame work on the CPU.
 *
 * Phase 3.9.3: parts can carry an animation tag (`anim`: phase and kind), stored per vertex in
 * the glowing and ornament batches; their shaders animate the brightness on the GPU (twinkling
 * bulbs, the pulsing star, slowly shimmering baubles). Bulbs and stars also register a *halo*
 * (`halo()`): a glow sprite drawn by one shared Points object (see atmosphere/glowFx.ts).
 */

/** Shared decoration materials. */
export type DecorMaterial = 'matte' | 'shiny' | 'glow' | 'snow' | 'ornament';
/** 'core' is always shown in Christmas Town; 'detail' only on Medium/High; 'low' (simplified stand-ins) only on Low. */
export type DecorLayer = 'core' | 'detail' | 'low';

export interface PartOptions {
  mat?: DecorMaterial;
  layer?: DecorLayer;
  /** Ignored (kept for readability): matte core parts cast shadows, everything else doesn't. */
  shadow?: boolean;
  /** Animation of glowing / ornament parts: phase 0..1 and kind (ANIM). Default: steady. */
  anim?: { phase: number; kind: AnimKind };
}

/** Animation kinds (stored in the vertex attribute `anim.y` as kind / 3). */
export const ANIM = { steady: 0, twinkle: 1, star: 2, shimmer: 3 } as const;
export type AnimKind = (typeof ANIM)[keyof typeof ANIM];

/** Glow sprite kinds (see atmosphere/glowFx.ts). */
export const HALO = { bulb: 0, star: 1, sparkle: 2, lamp: 3 } as const;
export type HaloKind = (typeof HALO)[keyof typeof HALO];

export interface Halo {
  x: number;
  y: number;
  z: number;
  color: Color;
  /** World-space diameter (m). */
  size: number;
  phase: number;
  kind: HaloKind;
  layer: DecorLayer;
}

/** Deterministic 0..1 value from a position: neighbouring bulbs get unrelated phases. */
export function phaseAt(x: number, y: number, z: number): number {
  const s = Math.sin(x * 12.9898 + y * 4.1414 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

interface Bucket {
  mat: DecorMaterial;
  layer: DecorLayer;
  pos: number[];
  nrm: number[];
  col: number[];
  anim: number[];
}

/** Areas: the town (|x| ≤ 66, |z| ≤ 52), the tree plaza north of it, and the rest of the field. */
const area = (x: number, z: number) =>
  Math.abs(x) <= 66 && Math.abs(z) <= 52 ? 'town' : z < -52 && z > -75 && Math.abs(x) < 40 ? 'plaza' : 'field';
const tmpColor = new Color();
const va = new Vector3(), vb = new Vector3(), vc = new Vector3(), e1 = new Vector3(), e2 = new Vector3(), n = new Vector3();

/** Template geometries are made non-indexed once per (geometry) and reused for every placement. */
const flatCache = new WeakMap<BufferGeometry, Float32Array>();
function flatPositions(geo: BufferGeometry): Float32Array {
  let arr = flatCache.get(geo);
  if (arr) return arr;
  const src = geo.index ? geo.toNonIndexed() : geo;
  arr = new Float32Array(src.attributes.position.array as ArrayLike<number>);
  if (src !== geo) src.dispose();
  flatCache.set(geo, arr);
  return arr;
}

export class DecorBuilder {
  private readonly buckets = new Map<string, Bucket>();
  triangles = 0;
  /** Glow sprites registered by bulbs and stars (built into Points by the caller). */
  readonly halos: Halo[] = [];

  /** Registers a glow sprite at p. */
  halo(p: Vector3, color: ColorRepresentation, size: number, kind: HaloKind, layer: DecorLayer = 'core', phase = phaseAt(p.x, p.y, p.z)): void {
    this.halos.push({ x: p.x, y: p.y, z: p.z, color: new Color(color), size, phase, kind, layer });
  }

  private bucket(x: number, z: number, o: PartOptions): Bucket {
    const mat = o.mat ?? 'matte', layer = o.layer ?? 'core';
    const key = `${mat}|${layer}|${area(x, z)}`;
    let b = this.buckets.get(key);
    if (!b) {
      b = { mat, layer, pos: [], nrm: [], col: [], anim: [] };
      this.buckets.set(key, b);
    }
    return b;
  }

  /**
   * Adds a template geometry transformed by `m`. `color` is one colour, or a function of the
   * world-space triangle (centre and flat normal) for per-face variation (snow dusting, shading).
   */
  add(
    geo: BufferGeometry,
    m: Matrix4,
    color: ColorRepresentation | ((c: Vector3, normal: Vector3, tri: number) => ColorRepresentation),
    o: PartOptions = {},
  ): void {
    const src = flatPositions(geo);
    const e = m.elements;
    const b = this.bucket(e[12], e[14], o);
    const fixed = typeof color === 'function' ? null : tmpColor.set(color).clone();
    const centre = new Vector3();
    for (let i = 0; i < src.length; i += 9) {
      va.fromArray(src, i).applyMatrix4(m);
      vb.fromArray(src, i + 3).applyMatrix4(m);
      vc.fromArray(src, i + 6).applyMatrix4(m);
      this.pushTri(b, va, vb, vc, fixed ?? tmpColor.set((color as (c: Vector3, n: Vector3, t: number) => ColorRepresentation)(
        centre.copy(va).add(vb).add(vc).multiplyScalar(1 / 3), n.subVectors(vb, va).cross(e2.subVectors(vc, va)).normalize(), i / 9,
      )), o.anim);
    }
  }

  /** Adds one world-space triangle (counter-clockwise seen from the front). */
  tri(a: Vector3, b: Vector3, c: Vector3, color: ColorRepresentation, o: PartOptions = {}): void {
    const bk = this.bucket((a.x + b.x + c.x) / 3, (a.z + b.z + c.z) / 3, o);
    this.pushTri(bk, a, b, c, tmpColor.set(color), o.anim);
  }

  /** Adds a quad a-b-c-d (counter-clockwise). */
  quad(a: Vector3, b: Vector3, c: Vector3, d: Vector3, color: ColorRepresentation, o: PartOptions = {}): void {
    this.tri(a, b, c, color, o);
    this.tri(a, c, d, color, o);
  }

  /** Triangle whose front face points along `facing` (winding fixed automatically). */
  triFacing(a: Vector3, b: Vector3, c: Vector3, facing: Vector3, color: ColorRepresentation, o: PartOptions = {}): void {
    n.subVectors(b, a).cross(e2.subVectors(c, a));
    if (n.dot(facing) < 0) this.tri(a, c, b, color, o);
    else this.tri(a, b, c, color, o);
  }

  /** Quad a-b-c-d whose front face points along `facing`. */
  quadFacing(a: Vector3, b: Vector3, c: Vector3, d: Vector3, facing: Vector3, color: ColorRepresentation, o: PartOptions = {}): void {
    this.triFacing(a, b, c, facing, color, o);
    this.triFacing(a, c, d, facing, color, o);
  }

  private pushTri(b: Bucket, a: Vector3, bb: Vector3, c: Vector3, col: Color, anim?: PartOptions['anim']): void {
    e1.subVectors(bb, a);
    e2.subVectors(c, a);
    n.crossVectors(e1, e2);
    const len = n.length();
    if (len < 1e-10) return;
    n.multiplyScalar(1 / len);
    b.pos.push(a.x, a.y, a.z, bb.x, bb.y, bb.z, c.x, c.y, c.z);
    for (let k = 0; k < 3; k++) {
      b.nrm.push(n.x, n.y, n.z);
      b.col.push(col.r, col.g, col.b);
      b.anim.push(anim ? anim.phase : 0, anim ? anim.kind / 3 : 0);
    }
    this.triangles++;
  }

  /** Builds the merged meshes. Geometries belong to the returned meshes; materials are shared. */
  build(materials: Record<DecorMaterial, Material>): { layers: Record<DecorLayer, Group>; meshes: Mesh[] } {
    const layers: Record<DecorLayer, Group> = { core: new Group(), detail: new Group(), low: new Group() };
    for (const [name, g] of Object.entries(layers)) g.name = `christmas-${name}`;
    const meshes: Mesh[] = [];
    for (const [key, b] of this.buckets) {
      if (!b.pos.length) continue;
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(new Float32Array(b.pos), 3));
      // Flat colours and face normals fit in 8 bits: 18 bytes per vertex instead of 36.
      geo.setAttribute('normal', new BufferAttribute(Int8Array.from(b.nrm, (v) => Math.round(v * 127)), 3, true));
      geo.setAttribute('color', new BufferAttribute(Uint8Array.from(b.col, (v) => Math.round(Math.min(1, Math.max(0, v)) * 255)), 3, true));
      if (b.mat === 'glow' || b.mat === 'ornament') {
        geo.setAttribute('anim', new BufferAttribute(Uint8Array.from(b.anim, (v) => Math.round(Math.min(1, Math.max(0, v)) * 255)), 2, true));
      }
      geo.computeBoundingSphere();
      geo.computeBoundingBox();
      const mesh = new Mesh(geo, materials[b.mat]);
      mesh.name = `xmas:${key}`;
      mesh.castShadow = b.mat === 'matte' && b.layer !== 'detail';
      mesh.receiveShadow = b.mat !== 'glow';
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      layers[b.layer].add(mesh);
      meshes.push(mesh);
    }
    this.buckets.clear();
    return { layers, meshes };
  }
}

/** Matrix helper: translation, yaw (Y rotation), optional extra rotation and scale. */
const _m = new Matrix4(), _r = new Matrix4(), _s = new Matrix4();
export function place(x: number, y: number, z: number, yaw = 0, sx = 1, sy = sx, sz = sx, rx = 0, rz = 0): Matrix4 {
  _m.makeTranslation(x, y, z);
  _r.makeRotationY(yaw);
  _m.multiply(_r);
  if (rx) _m.multiply(_r.makeRotationX(rx));
  if (rz) _m.multiply(_r.makeRotationZ(rz));
  _m.multiply(_s.makeScale(sx, sy, sz));
  return _m.clone();
}

/** Orientation from basis vectors (columns) plus a position. */
export function basis(origin: Vector3, xAxis: Vector3, yAxis: Vector3, zAxis: Vector3, scale = 1): Matrix4 {
  return new Matrix4().makeBasis(xAxis, yAxis, zAxis).scale(new Vector3(scale, scale, scale)).setPosition(origin);
}

/** Small deterministic PRNG (mulberry32) so the town is decorated the same way on every computer. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
