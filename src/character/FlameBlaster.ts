import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  OctahedronGeometry,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector2,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FLAME_INNER_POINTS, FLAME_OUTER_POINTS } from '../fx/powerupArt';

/**
 * Flame Blaster (Phase 3.6): a chubby toy fire gadget that replaces the axe while the power-up
 * lasts. Fictional and cartoonish on purpose: an egg-shaped orange body, a red flower-like
 * nozzle with a glowing mouth, a dark gray grip, a glowing crystal on top and a flame badge on
 * each side. No tanks, hoses or other realistic parts.
 *
 * Built like the axe: primitives merged into vertex-coloured geometry, created once and shared
 * by every character. Two draw calls per gadget: the lit body, and the unlit glowing details
 * (crystal, nozzle mouth, flame badges, little lights). No textures, no lights, no shadows.
 *
 * Local frame: the grip (where the hand holds it) is at the origin and runs along +Y; the
 * nozzle points along +Z. Metres before the character scale.
 */

const ORANGE = '#ff8a24';
const RED = '#e5412b';
const RED_DARK = '#b82e24';
const GRAY = '#45424f';
const GRAY_DARK = '#2f2c38';
const GLOW_YELLOW = '#ffd23d';
const GLOW_ORANGE = '#ffa21f';
const GLOW_CREAM = '#fff1a8';

/** Where the flame comes out (local frame, see above). */
export const NOZZLE_TIP = { y: 0.072, z: 0.19 };

let shared: { body: BufferGeometry; glow: BufferGeometry; bodyMat: MeshStandardMaterial; glowMat: MeshBasicMaterial } | null = null;

/** Non-indexed copy of `g` with one vertex colour and only position/normal/color (ready to merge). */
export function painted(g: BufferGeometry, color: string): BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  if (out !== g) g.dispose();
  for (const name of Object.keys(out.attributes)) if (name !== 'position' && name !== 'normal') out.deleteAttribute(name);
  const c = new Color(color);
  const n = out.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  out.setAttribute('color', new BufferAttribute(colors, 3));
  return out;
}

export function mergePainted(parts: BufferGeometry[], what: string): BufferGeometry {
  const merged = mergeGeometries(parts, false);
  if (!merged) throw new Error(`blaster: ${what} merge failed`);
  for (const p of parts) p.dispose();
  merged.computeBoundingSphere();
  return merged;
}

/** A flat flame shape (powerupArt's flame outline), `size` tall, facing +Z. */
function flameShape(points: readonly [number, number][], size: number, depth: number): BufferGeometry {
  const s = new Shape();
  points.forEach(([x, y], i) => (i ? s.lineTo(x * size, y * size) : s.moveTo(x * size, y * size)));
  s.closePath();
  const g = new ExtrudeGeometry(s, { depth, bevelEnabled: false });
  g.translate(0, 0, -depth / 2);
  return g;
}

function build() {
  const body: BufferGeometry[] = [];
  const glow: BufferGeometry[] = [];
  const cy = NOZZLE_TIP.y; // barrel axis height

  // Grip: a short rounded handle, raked back a little like a toy, with a ball at its end.
  const grip = new CylinderGeometry(0.021, 0.024, 0.085, 10, 1);
  grip.rotateX(-0.22);
  grip.translate(0, 0.0, -0.006);
  body.push(painted(grip, GRAY));
  const knob = new SphereGeometry(0.028, 12, 8);
  knob.translate(0, -0.046, -0.016);
  body.push(painted(knob, GRAY_DARK));

  // Body: a chubby egg, rounder at the back.
  const egg = new SphereGeometry(1, 20, 14);
  egg.scale(0.064, 0.06, 0.1);
  egg.translate(0, cy, 0.03);
  body.push(painted(egg, ORANGE));
  // Red tail cap.
  const tail = new SphereGeometry(1, 16, 10);
  tail.scale(0.046, 0.044, 0.03);
  tail.translate(0, cy, -0.066);
  body.push(painted(tail, RED));
  // Red band around the front of the body.
  const band = new TorusGeometry(0.056, 0.011, 8, 24);
  band.translate(0, cy, 0.088);
  body.push(painted(band, RED_DARK));

  // Nozzle: a short red bell, flared like a flower cup...
  const profile = [
    new Vector2(0.03, 0.0),
    new Vector2(0.034, 0.03),
    new Vector2(0.044, 0.062),
    new Vector2(0.058, 0.082),
    new Vector2(0.06, 0.09),
    new Vector2(0.052, 0.092),
    new Vector2(0.04, 0.084),
  ];
  const bell = new LatheGeometry(profile, 20);
  bell.rotateX(Math.PI / 2); // lathe axis +Y → +Z
  bell.translate(0, cy, 0.1);
  body.push(painted(bell, RED));
  // ...with five round "petals" on its rim.
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + Math.PI / 2;
    const petal = new SphereGeometry(0.015, 8, 6);
    petal.translate(Math.cos(a) * 0.058, cy + Math.sin(a) * 0.058, 0.188);
    body.push(painted(petal, i % 2 ? ORANGE : RED));
  }

  // Crystal socket on top of the body.
  const socket = new CylinderGeometry(0.024, 0.03, 0.02, 12, 1);
  socket.translate(0, cy + 0.058, 0.02);
  body.push(painted(socket, GRAY_DARK));

  // Flame badges: a red disc on each side of the body...
  for (const side of [1, -1]) {
    const disc = new CylinderGeometry(0.033, 0.033, 0.01, 18, 1);
    disc.rotateZ(Math.PI / 2);
    disc.translate(side * 0.058, cy + 0.002, 0.03);
    body.push(painted(disc, RED));
  }

  // --- Glowing details (unlit) ---
  // Magical crystal: a tall octahedron, warm yellow.
  const crystal = new OctahedronGeometry(0.03, 0);
  crystal.scale(0.85, 1.45, 0.85);
  crystal.rotateY(Math.PI / 4);
  crystal.translate(0, cy + 0.095, 0.02);
  glow.push(painted(crystal, GLOW_YELLOW));
  // Glowing mouth inside the nozzle.
  const mouth = new SphereGeometry(1, 14, 8);
  mouth.scale(0.044, 0.044, 0.012);
  mouth.translate(0, cy, 0.178);
  glow.push(painted(mouth, GLOW_CREAM));
  // Flame symbols on the side badges.
  for (const side of [1, -1]) {
    const outer = flameShape(FLAME_OUTER_POINTS, 0.05, 0.006);
    outer.rotateY((side * Math.PI) / 2);
    outer.translate(side * 0.064, cy + 0.002, 0.03);
    glow.push(painted(outer, GLOW_ORANGE));
    const inner = flameShape(FLAME_INNER_POINTS, 0.05, 0.006);
    inner.rotateY((side * Math.PI) / 2);
    inner.translate(side * 0.066, cy + 0.002, 0.03);
    glow.push(painted(inner, GLOW_CREAM));
  }
  // Two little lights on top, in front of the crystal.
  for (const x of [-0.026, 0.026]) {
    const dot = new SphereGeometry(0.009, 8, 6);
    dot.translate(x, cy + 0.05, 0.075);
    glow.push(painted(dot, GLOW_ORANGE));
  }

  return { body: mergePainted(body, 'flame body'), glow: mergePainted(glow, 'flame glow') };
}

function resources() {
  if (shared) return shared;
  const g = build();
  shared = {
    ...g,
    bodyMat: new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.45,
      metalness: 0,
      // Like the axe: a hint of self-illumination keeps the toy colours cheerful in the shade.
      emissive: '#3a1a08',
      emissiveIntensity: 0.7,
    }),
    glowMat: new MeshBasicMaterial({ vertexColors: true }),
  };
  return shared;
}

/** The shared glowing material (its colour is pulsed once per frame for every gadget). */
export function flameBlasterGlow(): MeshBasicMaterial {
  return resources().glowMat;
}

/**
 * A new gadget: a group with the two shared meshes and a `nozzle` marker at the tip (its +Z is
 * the flame's direction). Never casts a dynamic shadow.
 */
export function createFlameBlaster(): { object: Group; nozzle: Object3D } {
  const r = resources();
  const object = new Group();
  object.name = 'FlameBlaster';
  for (const [geo, mat] of [[r.body, r.bodyMat], [r.glow, r.glowMat]] as const) {
    const m = new Mesh(geo, mat);
    m.castShadow = false;
    m.receiveShadow = false;
    object.add(m);
  }
  const nozzle = new Object3D();
  nozzle.position.set(0, NOZZLE_TIP.y, NOZZLE_TIP.z);
  object.add(nozzle);
  return { object, nozzle };
}
