import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { activeFit } from './fits';

/**
 * Building blocks for the procedural cosmetic accessories (Phase 3.8).
 *
 * Every accessory is a few Three.js primitives shaped in the body-local frame (see koreezBody.ts),
 * painted with vertex colours and merged into one geometry: one draw call per accessory, built
 * once and shared by every character that wears it. All accessories share two materials.
 */

/** Paint for a part: one colour, or a colour chosen per vertex from its (final) position. */
export type Paint = string | ((x: number, y: number, z: number) => string);

/** Radius of the surface the accessory being built hugs, at height y of its frame (see fits.ts). */
export const radiusAt = (y: number) => activeFit().R(y);

export interface AccessoryMaterials {
  cloth: MeshStandardMaterial;
  shiny: MeshStandardMaterial;
  /** See-through tinted lenses and visors (Phase 3.12). */
  glass: MeshStandardMaterial;
}

let materials: AccessoryMaterials | null = null;

/**
 * The accessory materials: `cloth` (matte), `shiny` (gold, buckles, lenses) and `glass`
 * (tinted, see-through). Each is lit by its own vertex colour a little (like the body's
 * self-illumination), so whites stay white and colours stay cheerful on the shaded side while
 * blacks stay black.
 */
export function accessoryMaterials(): AccessoryMaterials {
  if (materials) return materials;
  const glass = glowMaterial(0.1, 0.1, 0.3);
  glass.transparent = true;
  glass.opacity = 0.55;
  glass.depthWrite = false;
  materials = { cloth: glowMaterial(0.78, 0, 0.2), shiny: glowMaterial(0.32, 0.25, 0.24), glass };
  return materials;
}

/** Emissive tinted by the vertex colour (the same function everywhere: one shader program). */
function tintEmissive(shader: { fragmentShader: string }): void {
  shader.fragmentShader = shader.fragmentShader.replace(
    'vec3 totalEmissiveRadiance = emissive;',
    'vec3 totalEmissiveRadiance = emissive * vColor.rgb;',
  );
}

/**
 * Vertex-coloured standard material lit a little by its own colour. The characters (Phase 3.12)
 * and the accessories all use it, so they share one shader program.
 */
export function glowMaterial(roughness: number, metalness: number, glow: number): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness, metalness, emissive: '#ffffff', emissiveIntensity: glow });
  m.onBeforeCompile = tintEmissive;
  return m;
}

const tmpColor = new Color();

/**
 * Finishes a shaped part for merging: non-indexed, one colour per vertex, only position, normal
 * and colour attributes. Shape (and displace) the indexed geometry first, so normals stay smooth.
 */
export function paint(g: BufferGeometry, color: Paint): BufferGeometry {
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const out = g.index ? g.toNonIndexed() : g;
  if (out !== g) g.dispose();
  for (const name of Object.keys(out.attributes)) if (name !== 'position' && name !== 'normal') out.deleteAttribute(name);
  const pos = out.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  if (typeof color === 'string') tmpColor.set(color);
  for (let i = 0; i < pos.count; i++) {
    if (typeof color !== 'string') tmpColor.set(color(pos.getX(i), pos.getY(i), pos.getZ(i)));
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  out.setAttribute('color', new BufferAttribute(colors, 3));
  return out;
}

/** Merges painted parts into one geometry (one draw call). */
export function merge(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(parts, false);
  if (!merged) throw new Error('accessory: geometry merge failed');
  for (const p of parts) p.dispose();
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/** Smooth pseudo-noise in about [-1, 1] (a few sine products; deterministic, no tables). */
export function noise3(x: number, y: number, z: number): number {
  return (
    Math.sin(x * 1.7 + Math.sin(z * 1.3) * 1.1) * Math.sin(y * 1.9 + 0.7) * 0.6 +
    Math.sin(z * 2.3 + x * 0.5 + 1.3) * Math.sin(x * 2.1 - y * 0.8) * 0.4
  );
}

/**
 * Lumpy, fluffy surface: moves each vertex along its normal by `amp` × noise(position × freq).
 * Works on indexed geometry (vertices at the same spot move together; normals are recomputed).
 */
export function fluffy(g: BufferGeometry, amp: number, freq: number, seed = 0): BufferGeometry {
  g.computeVertexNormals();
  const pos = g.attributes.position, nor = g.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const d = amp * noise3(x * freq + seed, y * freq - seed * 0.7, z * freq + seed * 1.3);
    pos.setXYZ(i, x + nor.getX(i) * d, y + nor.getY(i) * d, z + nor.getZ(i) * d);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Parametric surface on a (nu × nv) grid: `fn(u, v, out)` with u, v ∈ [0, 1]. Faces point
 * toward +u × +v... ordered so that with u running left→right and v top→bottom, seen from
 * outside, the surface faces the viewer.
 */
export function surface(nu: number, nv: number, fn: (u: number, v: number, out: Vector3) => void): BufferGeometry {
  const p = new Vector3();
  const positions: number[] = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      fn(i / nu, j / nv, p);
      positions.push(p.x, p.y, p.z);
    }
  }
  const index: number[] = [];
  const row = nu + 1;
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Reverses the winding (and normals): the back side of a thin shell. */
export function flipped(g: BufferGeometry): BufferGeometry {
  const idx = g.index!;
  for (let i = 0; i < idx.count; i += 3) {
    const b = idx.getX(i + 1);
    idx.setX(i + 1, idx.getX(i + 2));
    idx.setX(i + 2, b);
  }
  g.computeVertexNormals();
  return g;
}

const UP = new Vector3(0, 1, 0);

/** Tapered cylinder from `a` to `b` (radius r0 at a, r1 at b) with a ball at the far end. */
export function limb(a: Vector3, b: Vector3, r0: number, r1: number, segments = 7): BufferGeometry[] {
  const dir = new Vector3().subVectors(b, a);
  const len = dir.length();
  const cyl = new CylinderGeometry(r1, r0, len, segments, 1, true);
  const m = new Matrix4().compose(
    new Vector3().addVectors(a, b).multiplyScalar(0.5),
    new Quaternion().setFromUnitVectors(UP, dir.normalize()),
    new Vector3(1, 1, 1),
  );
  cyl.applyMatrix4(m);
  const tip = new SphereGeometry(r1, segments, 5);
  tip.translate(b.x, b.y, b.z);
  return [cyl, tip];
}

/**
 * Rounded box (a superellipsoid): `round` = 1 is a sphere, small values approach a box.
 * Centred at the origin with the given full sizes.
 */
export function roundedBox(w: number, h: number, d: number, round = 0.3, segments = 16): BufferGeometry {
  const g = new SphereGeometry(1, segments, Math.max(6, segments * 0.75));
  const pos = g.attributes.position;
  const f = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), round);
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, f(pos.getX(i)) * w * 0.5, f(pos.getY(i)) * h * 0.5, f(pos.getZ(i)) * d * 0.5);
  g.computeVertexNormals();
  return g;
}

/**
 * Bends a part built along +Y (from y = 0 to `length`) so that its axis curves over toward the
 * horizontal direction (dx, dz): the axis tilts by `bend` × (y / length)^`power` radians.
 * Used for floppy hats (Santa, elf).
 */
export function bendY(g: BufferGeometry, length: number, bend: number, dx: number, dz: number, power = 1.6): BufferGeometry {
  const steps = 64;
  // Centre line: arc-length parametrised, tilting toward D as it rises.
  const cy: number[] = [0], cd: number[] = [0];
  for (let i = 1; i <= steps; i++) {
    const s = (i - 0.5) / steps;
    const phi = bend * Math.pow(s, power);
    cy.push(cy[i - 1] + Math.cos(phi) * (length / steps));
    cd.push(cd[i - 1] + Math.sin(phi) * (length / steps));
  }
  const dl = Math.hypot(dx, dz) || 1;
  const Dx = dx / dl, Dz = dz / dl;
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const s = Math.min(1, Math.max(0, y / length));
    const k = s * steps, k0 = Math.min(steps - 1, Math.floor(k)), f = k - k0;
    const centerY = cy[k0] + (cy[k0 + 1] - cy[k0]) * f;
    const centerD = cd[k0] + (cd[k0 + 1] - cd[k0]) * f;
    const phi = bend * Math.pow(s, power);
    // Offset from the axis: along D (tilts with the axis) and sideways (unchanged).
    const oD = x * Dx + z * Dz;
    const oSx = x - oD * Dx, oSz = z - oD * Dz;
    const nd = oD * Math.cos(phi), ny = -oD * Math.sin(phi);
    pos.setXYZ(i, oSx + Dx * (centerD + nd), centerY + ny + (y - s * length), oSz + Dz * (centerD + nd));
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Distance from (0, yc, 0) along the direction (sin β forward/back, cos β up) in the plane x = x0
 * at which the line meets the body surface. Lets straps and trims hug the egg-shaped body.
 */
export function bodyHit(x0: number, yc: number, beta: number): number {
  let lo = 0, hi = 0.6;
  for (let i = 0; i < 30; i++) {
    const d = (lo + hi) / 2;
    const y = yc + d * Math.cos(beta), z = d * Math.sin(beta);
    const inside = Math.hypot(x0, z) < radiusAt(y) && y > 0 && y < activeFit().top;
    if (inside) lo = d;
    else hi = d;
  }
  return lo;
}

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
