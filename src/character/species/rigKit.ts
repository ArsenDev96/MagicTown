import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, LatheGeometry, Quaternion, SphereGeometry, TubeGeometry, Vector2, Vector3 } from 'three';
import type { QualityLevel } from '../../core/quality';

/**
 * Geometry helpers for the procedural species (Phase 3.12). Every part is shaped, coloured per
 * vertex and merged (kit.ts `merge`), so a character is a dozen draw calls sharing three
 * materials; geometry is built once per species, detail level and colour and shared.
 */

/** Geometry detail follows the graphics preset. */
export type Detail = QualityLevel;
const FACTOR: Record<Detail, number> = { low: 0.5, medium: 0.75, high: 1 };

/** Segment count `n` (designed for High) at the given detail, at least `min`. */
export const seg = (n: number, d: Detail, min = 4) => Math.max(min, Math.round(n * FACTOR[d]));

/** Colour function for `shade`: writes the colour of the vertex at (x, y, z) with normal n into `out`. */
export type Shader = (x: number, y: number, z: number, n: Vector3, out: Color) => void;

const tmpN = new Vector3();
const tmpC = new Color();

/**
 * Finishes a shaped part for merging (like kit.ts `paint`, with a colour per vertex computed from
 * its position and normal): non-indexed, position / normal / colour only.
 */
export function shade(g: BufferGeometry, fn: Shader | string): BufferGeometry {
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const out = g.index ? g.toNonIndexed() : g;
  if (out !== g) g.dispose();
  for (const name of Object.keys(out.attributes)) if (name !== 'position' && name !== 'normal') out.deleteAttribute(name);
  const pos = out.attributes.position, nor = out.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  if (typeof fn === 'string') tmpC.set(fn);
  for (let i = 0; i < pos.count; i++) {
    if (typeof fn !== 'string') {
      tmpN.set(nor.getX(i), nor.getY(i), nor.getZ(i));
      fn(pos.getX(i), pos.getY(i), pos.getZ(i), tmpN, tmpC);
    }
    colors[i * 3] = tmpC.r;
    colors[i * 3 + 1] = tmpC.g;
    colors[i * 3 + 2] = tmpC.b;
  }
  out.setAttribute('color', new BufferAttribute(colors, 3));
  return out;
}

/** Parsed palette colours, cached (shaders mix them per vertex). */
const parsed = new Map<string, Color>();
export function col(hex: string): Color {
  let c = parsed.get(hex);
  if (!c) {
    c = new Color(hex);
    parsed.set(hex, c);
  }
  return c;
}

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Surface of revolution of radius R(y) for y from y0 to y1, closed at the poles where R is 0. */
export function profileLathe(R: (y: number) => number, y0: number, y1: number, rows: number, radial: number): LatheGeometry {
  const pts: Vector2[] = [];
  for (let i = 0; i <= rows; i++) {
    // Rows packed a little closer near the poles, where the curvature is.
    const t = 0.5 - 0.5 * Math.cos((i / rows) * Math.PI);
    const y = y0 + (y1 - y0) * t;
    pts.push(new Vector2(Math.max(0.0004, R(y)), y));
  }
  return new LatheGeometry(pts, radial);
}

/** Ellipsoid with radii (rx, ry, rz) centred at (x, y, z). */
export function ellipsoid(rx: number, ry: number, rz: number, x: number, y: number, z: number, w: number, h: number): SphereGeometry {
  const g = new SphereGeometry(1, w, h);
  g.scale(rx, ry, rz);
  g.translate(x, y, z);
  return g;
}

const Z = new Vector3(0, 0, 1);
const q = new Quaternion();

/** Turns a part made facing +Z so that it faces `normal`, then moves it to `at`. */
export function orient<T extends BufferGeometry>(g: T, at: Vector3, normal: Vector3): T {
  q.setFromUnitVectors(Z, tmpN.copy(normal).normalize());
  g.applyQuaternion(q);
  g.translate(at.x, at.y, at.z);
  return g;
}

/**
 * A tube through `points` whose radius goes from r0 to r1 (`radius(u)` overrides), closed with a
 * ball at the far end: horns, antennae, fingers.
 */
export function taperTube(points: Vector3[], r0: number, r1: number, tubular: number, radial: number, radius?: (u: number) => number): BufferGeometry[] {
  const curve = new CatmullRomCurve3(points);
  const g = new TubeGeometry(curve, tubular, 1, radial, false);
  const pos = g.attributes.position;
  const c = new Vector3();
  for (let i = 0; i <= tubular; i++) {
    const u = i / tubular;
    curve.getPointAt(u, c);
    const r = radius ? radius(u) : r0 + (r1 - r0) * u;
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      pos.setXYZ(k, c.x + (pos.getX(k) - c.x) * r, c.y + (pos.getY(k) - c.y) * r, c.z + (pos.getZ(k) - c.z) * r);
    }
  }
  g.computeVertexNormals();
  const end = curve.getPointAt(1);
  const tip = new SphereGeometry(radius ? radius(1) : r1, radial, Math.max(3, radial >> 1));
  tip.translate(end.x, end.y, end.z);
  return [g, tip];
}

/**
 * Smooth normals across seams and poles: computes vertex normals, then averages the normals of
 * vertices at the same position (a wrapped surface's seam, a pole's fan). Indexed geometry.
 */
export function smoothNormals<T extends BufferGeometry>(g: T): T {
  g.computeVertexNormals();
  const pos = g.attributes.position, nor = g.attributes.normal;
  const groups = new Map<string, number[]>();
  for (let i = 0; i < pos.count; i++) {
    const k = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
    const list = groups.get(k);
    if (list) list.push(i);
    else groups.set(k, [i]);
  }
  const n = new Vector3();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    n.set(0, 0, 0);
    for (const i of list) n.x += nor.getX(i), n.y += nor.getY(i), n.z += nor.getZ(i);
    n.normalize();
    for (const i of list) nor.setXYZ(i, n.x, n.y, n.z);
  }
  return g;
}

/**
 * Azimuth for u ∈ [0, 1] (−π … π, the front at u = ½) with about twice the density in front:
 * wrapped surfaces put their detail on the face, where it shows.
 */
export const frontAz = (u: number) => {
  const t = u * 2 - 1;
  return Math.PI * (0.45 * t + 0.55 * t * t * t);
};

/** Gaussian bump: 1 at the centre, ~0.37 at one `w` away. */
export const bump = (d: number, w: number) => Math.exp(-((d / w) ** 2));

/** Mirrors a geometry across x = 0 (positions, normals and winding), for the other side. */
export function mirrorX(g: BufferGeometry): BufferGeometry {
  const m = g.clone();
  const p = m.attributes.position, n = m.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    p.setX(i, -p.getX(i));
    if (n) n.setX(i, -n.getX(i));
  }
  // Non-indexed triangles: swap two corners of each to keep them facing out.
  if (!m.index) {
    for (const name of Object.keys(m.attributes)) {
      const a = m.attributes[name];
      for (let t = 0; t < a.count; t += 3) {
        for (let k = 0; k < a.itemSize; k++) {
          const v = a.getComponent(t + 1, k);
          a.setComponent(t + 1, k, a.getComponent(t + 2, k));
          a.setComponent(t + 2, k, v);
        }
      }
    }
  }
  m.computeBoundingBox();
  m.computeBoundingSphere();
  return m;
}
