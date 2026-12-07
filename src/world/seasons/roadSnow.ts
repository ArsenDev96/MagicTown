import { Vector3, type Mesh } from 'three';
import type { DecorBuilder } from './decorBatch';

/**
 * Low snow banks along the road edges (Phase 3.9, Medium/High): the outline of the Roads mesh, on the road
 * side of each curb, 0.3–0.75 m wide and 5–13 cm high, with gaps at the zebra crossings so
 * pedestrian paths stay clear. Decorative only (no collision; the road stays walkable as before).
 */

const SEGMENT = 2;
const BANK = '#eef3f9';
const BANK_SIDE = '#d7e2ee';

function smoothNoise(s: number, seed: number): number {
  const i = Math.floor(s), f = s - i;
  const h = (k: number) => {
    let x = Math.imul((k + seed * 977) | 0, 0x27d4eb2d);
    x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
    return ((x ^ (x >>> 13)) >>> 0) / 4294967296;
  };
  const u = f * f * (3 - 2 * f);
  return h(i) * (1 - u) + h(i + 1) * u;
}

export function addRoadSnowBanks(b: DecorBuilder, roads: Mesh, markings: Mesh | null): { edges: number; length: number } {
  roads.updateWorldMatrix(true, false);
  const pos = roads.geometry.attributes.position;
  const index = roads.geometry.index;
  const tris = index ? index.count / 3 : pos.count / 3;
  const verts: Vector3[] = [];
  const weld = new Map<string, number>();
  const tmp = new Vector3();
  const vid = () => {
    const key = `${Math.round(tmp.x * 100)},${Math.round(tmp.z * 100)}`;
    let id = weld.get(key);
    if (id === undefined) {
      id = verts.length;
      weld.set(key, id);
      verts.push(tmp.clone());
    }
    return id;
  };
  const edges = new Map<string, { a: number; b: number; c: number; count: number }>();
  const triList: number[][] = [];
  for (let t = 0; t < tris; t++) {
    const ids: number[] = [];
    for (let k = 0; k < 3; k++) {
      tmp.fromBufferAttribute(pos, index ? index.getX(t * 3 + k) : t * 3 + k).applyMatrix4(roads.matrixWorld);
      ids.push(vid());
    }
    triList.push(ids);
    for (let k = 0; k < 3; k++) {
      const a = ids[k], c = ids[(k + 1) % 3], third = ids[(k + 2) % 3];
      const key = a < c ? `${a}_${c}` : `${c}_${a}`;
      const e = edges.get(key);
      if (e) e.count++;
      else edges.set(key, { a, b: c, c: third, count: 1 });
    }
  }

  // Zebra crossings: road-marking vertices near the edges (lane dashes are far from any edge).
  const marks = new Set<string>();
  if (markings) {
    markings.updateWorldMatrix(true, false);
    const mp = markings.geometry.attributes.position;
    for (let i = 0; i < mp.count; i++) {
      tmp.fromBufferAttribute(mp, i).applyMatrix4(markings.matrixWorld);
      marks.add(`${Math.floor(tmp.x)},${Math.floor(tmp.z)}`);
    }
  }
  const nearMarking = (x: number, z: number) => {
    const ix = Math.floor(x), iz = Math.floor(z);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (marks.has(`${ix + dx},${iz + dz}`)) return true;
    return false;
  };

  /** Is (x, z) on the road surface? (Separate road pieces meet without shared edges.) */
  const onRoad = (x: number, z: number) => {
    for (const [i, j, k] of triList) {
      const A = verts[i], B = verts[j], Cv = verts[k];
      const d1 = (x - B.x) * (A.z - B.z) - (A.x - B.x) * (z - B.z);
      const d2 = (x - Cv.x) * (B.z - Cv.z) - (B.x - Cv.x) * (z - Cv.z);
      const d3 = (x - A.x) * (Cv.z - A.z) - (Cv.x - A.x) * (z - A.z);
      const neg = d1 < 0 || d2 < 0 || d3 < 0, pos2 = d1 > 0 || d2 > 0 || d3 > 0;
      if (!(neg && pos2)) return true;
    }
    return false;
  };

  let count = 0, total = 0, seed = 0;
  const dir = new Vector3(), inward = new Vector3(), up = new Vector3(0, 1, 0);
  for (const e of edges.values()) {
    if (e.count !== 1) continue;
    const a = verts[e.a], c = verts[e.b];
    dir.subVectors(c, a).setY(0);
    const len = dir.length();
    if (len < 0.5) continue;
    dir.divideScalar(len);
    inward.set(-dir.z, 0, dir.x);
    // Inward = towards the triangle's third vertex (the road).
    if (inward.dot(tmp.subVectors(verts[e.c], a)) < 0) inward.negate();
    count++;
    total += len;
    seed++;
    const steps = Math.max(1, Math.round(len / SEGMENT));
    type Prof = { q0: Vector3; q1: Vector3; q2: Vector3; q3: Vector3; on: boolean };
    let prev: Prof | null = null;
    for (let s = 0; s <= steps; s++) {
      const d = (s / steps) * len;
      const base = a.clone().addScaledVector(dir, d);
      const w = 0.3 + 0.45 * smoothNoise(d / 3.1, seed);
      const h = 0.05 + 0.08 * smoothNoise(d / 2.3 + 17, seed);
      // Taper to nothing at crossings and at the ends of an edge.
      const on = s > 0 && s < steps && !nearMarking(base.x + inward.x * 0.5, base.z + inward.z * 0.5) && !onRoad(base.x - inward.x * 0.4, base.z - inward.z * 0.4);
      const k = on ? 1 : 0.02;
      const y = base.y;
      const cur: Prof = {
        q0: base.clone().addScaledVector(inward, -0.25).setY(y - 0.05),
        q1: base.clone().addScaledVector(inward, 0.04).setY(y + h * k),
        q2: base.clone().addScaledVector(inward, w * 0.5 * k).setY(y + h * 0.8 * k),
        q3: base.clone().addScaledVector(inward, w * k + 0.05).setY(y - 0.012),
        on,
      };
      if (prev && (prev.on || cur.on)) {
        const facing = inward.clone().add(up);
        const o = { mat: 'snow' as const, layer: 'detail' as const };
        b.quadFacing(prev.q0, cur.q0, cur.q1, prev.q1, up, BANK_SIDE, o);
        b.quadFacing(prev.q1, cur.q1, cur.q2, prev.q2, up, BANK, o);
        b.quadFacing(prev.q2, cur.q2, cur.q3, prev.q3, facing, BANK_SIDE, o);
      }
      prev = cur;
    }
  }
  return { edges: count, length: total };
}
