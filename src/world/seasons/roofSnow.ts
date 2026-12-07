import { Vector3, type Mesh } from 'three';
import type { DecorBuilder } from './decorBatch';

/**
 * Roof analysis and snow caps (Phase 3.9).
 *
 * All buildings share one texture-atlas material, so roofs can't be found by material. They are
 * found from geometry instead, with the same rule the rooftop collision uses (Town.ts,
 * Phase 3.5.1): faces flatter than 60° (normal.y ≥ 0.5) reaching above head height (1.8 m).
 * Walls, gables and trim are steeper and never get snow.
 *
 * Snow is a separate decorative mesh: the roof faces are welded, pushed up along their averaged
 * normals by the snow thickness (so the snow sits on the roof, with no z-fighting) and closed by a
 * rounded lip along the open edges that hangs slightly over the eaves. Roof triangles and
 * collisions are untouched; players on a roof stand on the real roof, ankle-deep in the snow.
 */

export const ROOF_UP = 0.5;
export const ROOF_MIN_Y = 1.8;

export type RoofEdgeKind = 'eave' | 'rake' | 'other';

export interface RoofEdge {
  /** Edge on the real roof surface (world space), a→b. */
  a: Vector3;
  b: Vector3;
  /** Horizontal outward direction (unit, y = 0). */
  out: Vector3;
  kind: RoofEdgeKind;
  /** Connected roof patch the edge belongs to, and that patch's area (m²): small ledges and hoods are < 3 m². */
  part: number;
  partArea: number;
}

export interface RoofGable {
  /** Top of the gable (meeting point of two rake edges). */
  apex: Vector3;
  /** Height of the eaves below it. */
  eaveY: number;
  out: Vector3;
}

export interface RoofInfo {
  edges: RoofEdge[];
  gables: RoofGable[];
  /** Number of roof faces found (0 = no roof, e.g. a porch deck). */
  faces: number;
  minY: number;
  maxY: number;
}

export interface SnowCapOptions {
  /** Snow thickness (m) above the roof surface. */
  thickness: number;
  /** Extra hang below the eave lip (m), randomised per sample. */
  drip: number;
}

const SNOW_TOP = '#ffffff';
const SNOW_LIP = '#e9f0f7';
const SNOW_UNDER = '#c9d7e6';

/** Deterministic 0..1 hash of a world position (same value for a shared vertex on every face). */
function hash3(x: number, y: number, z: number): number {
  let h = Math.imul(Math.round(x * 50), 73856093) ^ Math.imul(Math.round(y * 50), 19349663) ^ Math.imul(Math.round(z * 50), 83492791);
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/**
 * Analyses the roof of one building mesh (world space) and, when `builder` is given, adds its
 * snow cap. Returns eaves, rakes and gables for lights and wreaths.
 */
export function analyzeRoof(mesh: Mesh, builder: DecorBuilder | null, snow: SnowCapOptions): RoofInfo {
  mesh.updateWorldMatrix(true, false);
  const pos = mesh.geometry.attributes.position;
  const index = mesh.geometry.index;
  const triCount = index ? index.count / 3 : pos.count / 3;

  // 1. Roof faces, welded by position.
  const verts: Vector3[] = [];
  const vNormals: Vector3[] = [];
  const vFaces: number[][] = [];
  const weld = new Map<string, number>();
  const vid = (v: Vector3) => {
    const key = `${Math.round(v.x * 200)},${Math.round(v.y * 200)},${Math.round(v.z * 200)}`;
    let id = weld.get(key);
    if (id === undefined) {
      id = verts.length;
      weld.set(key, id);
      verts.push(v.clone());
      vNormals.push(new Vector3());
      vFaces.push([]);
    }
    return id;
  };
  const faces: { v: [number, number, number]; n: Vector3 }[] = [];
  const p = [new Vector3(), new Vector3(), new Vector3()];
  const e1 = new Vector3(), e2 = new Vector3();
  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) p[k].fromBufferAttribute(pos, index ? index.getX(t * 3 + k) : t * 3 + k).applyMatrix4(mesh.matrixWorld);
    if (Math.max(p[0].y, p[1].y, p[2].y) <= ROOF_MIN_Y) continue;
    const n = e1.subVectors(p[1], p[0]).cross(e2.subVectors(p[2], p[0]));
    const len = n.length();
    if (len < 1e-8 || n.y / len < ROOF_UP) continue;
    const ids: [number, number, number] = [vid(p[0]), vid(p[1]), vid(p[2])];
    if (ids[0] === ids[1] || ids[1] === ids[2] || ids[0] === ids[2]) continue;
    const fn = n.clone().divideScalar(len);
    const f = faces.length;
    faces.push({ v: ids, n: fn });
    for (const id of ids) {
      vNormals[id].addScaledVector(fn, len);
      vFaces[id].push(f);
    }
  }
  const info: RoofInfo = { edges: [], gables: [], faces: faces.length, minY: Infinity, maxY: -Infinity };
  if (!faces.length) return info;

  // 2. Edges (shared = interior), connected parts.
  const edgeMap = new Map<string, { a: number; b: number; face: number; count: number }>();
  const parent = faces.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let f = 0; f < faces.length; f++) {
    const v = faces[f].v;
    for (let k = 0; k < 3; k++) {
      const a = v[k], b = v[(k + 1) % 3];
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      const e = edgeMap.get(key);
      if (e) {
        e.count++;
        parent[find(f)] = find(e.face);
      } else edgeMap.set(key, { a, b, face: f, count: 1 });
    }
  }
  const partMin = new Map<number, number>();
  const partArea = new Map<number, number>();
  for (let f = 0; f < faces.length; f++) {
    const r = find(f);
    const [i0, i1, i2] = faces[f].v;
    partArea.set(r, (partArea.get(r) ?? 0) + e1.subVectors(verts[i1], verts[i0]).cross(e2.subVectors(verts[i2], verts[i0])).length() / 2);
    let m = partMin.get(r) ?? Infinity;
    for (const id of faces[f].v) {
      m = Math.min(m, verts[id].y);
      info.minY = Math.min(info.minY, verts[id].y);
      info.maxY = Math.max(info.maxY, verts[id].y);
    }
    partMin.set(r, m);
  }

  // 3. Snow top: vertices pushed along the averaged normal, so the slab is `thickness` deep on every face.
  const top: Vector3[] = verts.map((v, i) => {
    const n = vNormals[i].normalize();
    let minDot = 1;
    for (const f of vFaces[i]) minDot = Math.min(minDot, n.dot(faces[f].n));
    const t = snow.thickness * (0.85 + 0.3 * hash3(v.x, v.y, v.z));
    return v.clone().addScaledVector(n, t / Math.max(0.6, minDot));
  });
  if (builder) {
    for (const f of faces) builder.tri(top[f.v[0]], top[f.v[1]], top[f.v[2]], SNOW_TOP, { mat: 'snow' });
  }

  // 4. Open edges: classify (eave / rake), and close the slab with a rounded, overhanging lip.
  const dir = new Vector3(), out3 = new Vector3();
  const lipStarts = new Map<number, { p1: Vector3; p2: Vector3; out: Vector3 }>();
  const lipEnds = new Map<number, { p1: Vector3; p2: Vector3; out: Vector3 }>();
  for (const e of edgeMap.values()) {
    if (e.count !== 1) continue;
    const a = verts[e.a], b = verts[e.b];
    const fn = faces[e.face].n;
    dir.subVectors(b, a);
    const len = dir.length();
    if (len < 0.02) continue;
    // Faces are counter-clockwise seen from above: the inside is to the left of a→b.
    out3.crossVectors(dir, fn).normalize();
    const outH = new Vector3(out3.x, 0, out3.z);
    if (outH.lengthSq() < 1e-6) outH.set(1, 0, 0);
    outH.normalize();
    const part = find(e.face);
    const slope = Math.abs(dir.y) / len;
    const kind: RoofEdgeKind =
      len > 0.7 && slope < 0.08 && (a.y + b.y) / 2 < (partMin.get(part) ?? 0) + 0.35 ? 'eave' : len > 0.7 && slope > 0.15 ? 'rake' : 'other';
    info.edges.push({ a: a.clone(), b: b.clone(), out: outH, kind, part, partArea: partArea.get(part) ?? 0 });
    if (!builder) continue;

    const steps = Math.max(1, Math.round(len / 0.6));
    const drip = kind === 'eave' ? snow.drip : snow.drip * 0.35;
    let prev: { p0: Vector3; p1: Vector3; p2: Vector3 } | null = null;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const base = a.clone().lerp(b, t);
      const p0 = top[e.a].clone().lerp(top[e.b], t);
      const thick = p0.distanceTo(base);
      // Ends of the edge stay unjittered so neighbouring edges meet.
      const jitter = s === 0 || s === steps ? 0.5 : hash3(base.x * 3.1, base.y, base.z * 2.7);
      const p1 = p0.clone().addScaledVector(out3, 0.045).addScaledVector(fn, -thick * 0.35);
      const p2 = base.clone().addScaledVector(out3, 0.03).addScaledVector(fn, -(0.02 + drip * jitter));
      const cur = { p0, p1, p2 };
      if (prev) {
        builder.quadFacing(prev.p0, cur.p0, cur.p1, prev.p1, out3, SNOW_LIP, { mat: 'snow', layer: 'detail' });
        builder.quadFacing(prev.p1, cur.p1, cur.p2, prev.p2, out3, SNOW_UNDER, { mat: 'snow', layer: 'detail' });
      }
      prev = cur;
      if (s === steps) {
        // Low quality: one plain quad closes the edge instead of the rounded, dripping lip.
        const lo0 = a.clone().addScaledVector(out3, 0.03).addScaledVector(fn, -0.03);
        const lo1 = b.clone().addScaledVector(out3, 0.03).addScaledVector(fn, -0.03);
        builder.quadFacing(top[e.a], top[e.b], lo1, lo0, out3, SNOW_LIP, { mat: 'snow', layer: 'low' });
      }
      if (s === 0) lipStarts.set(e.a, { p1, p2, out: out3.clone() });
      if (s === steps) lipEnds.set(e.b, { p1, p2, out: out3.clone() });
    }
  }
  // Corners: close the wedge between the lips of two open edges meeting at a vertex.
  if (builder) {
    for (const [v, end] of lipEnds) {
      const start = lipStarts.get(v);
      if (!start || end.out.dot(start.out) > 0.999) continue;
      const hint = end.out.clone().add(start.out).normalize();
      builder.triFacing(top[v], end.p1, start.p1, hint, SNOW_LIP, { mat: 'snow', layer: 'detail' });
      builder.quadFacing(end.p1, start.p1, start.p2, end.p2, hint, SNOW_UNDER, { mat: 'snow', layer: 'detail' });
    }
  }

  // 5. Gables: two rakes of the same patch meeting at their top, facing the same way.
  const rakes = info.edges.filter((e) => e.kind === 'rake');
  for (let i = 0; i < rakes.length; i++) {
    for (let j = i + 1; j < rakes.length; j++) {
      const r1 = rakes[i], r2 = rakes[j];
      if (r1.part !== r2.part || r1.out.dot(r2.out) < 0.9) continue;
      const top1 = r1.a.y > r1.b.y ? r1.a : r1.b, top2 = r2.a.y > r2.b.y ? r2.a : r2.b;
      if (top1.distanceTo(top2) > 0.05) continue;
      const low = Math.min(r1.a.y, r1.b.y, r2.a.y, r2.b.y);
      info.gables.push({ apex: top1.clone(), eaveY: low, out: r1.out.clone().add(r2.out).normalize() });
    }
  }
  return info;
}
