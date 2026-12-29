import {
  CapsuleGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
} from 'three';
import { mergePainted, painted } from './FlameBlaster';

/**
 * Survival's hand-held weapons (Phase 3.21.8): the Plasma Blaster (a sleek white and navy toy ray gun with glowing blue rings along a
 * long barrel) and the Arc Blaster (a stubby violet coil with two copper horns and a spark between them). Fictional and cartoonish, like the
 * Flame Blaster, and built the same way: primitives merged into vertex-coloured geometry, made once and shared by every character;
 * two draw calls each (the lit body, the unlit glow). No textures, no lights, no shadows.
 *
 * Local frame: the grip is at the origin and runs along +Y; the muzzle points along +Z. Metres before the character scale.
 */
export type BlasterKind = 'plasma' | 'arc';

/** Toy-sized: big enough to tell apart from the game camera, behind a round alien. */
const SCALE = 1.5;

/** Where the shot comes out (local frame). */
const MUZZLE: Record<BlasterKind, { y: number; z: number }> = { plasma: { y: 0.07, z: 0.285 }, arc: { y: 0.075, z: 0.2 } };

const WHITE = '#eef3ff';
const NAVY = '#2b3a78';
const NAVY_DARK = '#1c2550';
const BLUE = '#3f9bff';
const BLUE_LIGHT = '#bfe6ff';
const VIOLET = '#6d3fc4';
const VIOLET_DARK = '#3d2380';
const COPPER = '#e39a4e';
const YELLOW = '#ffe45c';
const LILAC = '#e3d2ff';

const parts = new Map<BlasterKind, { body: BufferGeometry; glow: BufferGeometry }>();
let mats: { body: MeshStandardMaterial; glow: MeshBasicMaterial } | null = null;

/** A primitive along the barrel (+Z), its middle at height `y` and depth `z`. */
const along = (g: BufferGeometry, y: number, z: number) => { g.rotateX(Math.PI / 2); g.translate(0, y, z); return g; };

/** The grip they share: a short raked handle with a ball at its end. */
function grip(body: BufferGeometry[], color: string, dark: string): void {
  const handle = new CylinderGeometry(0.02, 0.024, 0.09, 10, 1);
  handle.rotateX(-0.22);
  handle.translate(0, 0, -0.006);
  const knob = new SphereGeometry(0.027, 10, 8);
  knob.translate(0, -0.048, -0.017);
  body.push(painted(handle, color), painted(knob, dark));
}

function buildPlasma() {
  const body: BufferGeometry[] = [];
  const glow: BufferGeometry[] = [];
  const cy = MUZZLE.plasma.y;
  grip(body, NAVY, NAVY_DARK);
  // A rounded white body with a navy tail cap and a small fin on top.
  body.push(painted(along(new CapsuleGeometry(0.05, 0.07, 6, 16), cy, 0.01), WHITE));
  const tail = new SphereGeometry(0.04, 12, 8);
  tail.scale(1, 1, 0.75);
  tail.translate(0, cy, -0.07);
  body.push(painted(tail, NAVY));
  const fin = new ConeGeometry(0.03, 0.06, 4, 1);
  fin.scale(0.35, 1, 1.4);
  fin.rotateX(-0.5);
  fin.translate(0, cy + 0.066, -0.03);
  body.push(painted(fin, NAVY));
  // The long slim barrel and its flared muzzle.
  body.push(painted(along(new CylinderGeometry(0.022, 0.03, 0.17, 14, 1), cy, 0.17), NAVY));
  body.push(painted(along(new CylinderGeometry(0.043, 0.024, 0.034, 16, 1), cy, 0.258), WHITE));
  // Glow: three rings along the barrel, the muzzle, a plasma cell on each side.
  for (const [z, r] of [[0.115, 0.036], [0.16, 0.034], [0.205, 0.032]] as const) {
    const ring = new TorusGeometry(r, 0.008, 8, 20);
    ring.translate(0, cy, z);
    glow.push(painted(ring, BLUE));
  }
  const mouth = new SphereGeometry(1, 12, 8);
  mouth.scale(0.031, 0.031, 0.012);
  mouth.translate(0, cy, 0.274);
  glow.push(painted(mouth, BLUE_LIGHT));
  for (const side of [1, -1]) {
    const cell = new CapsuleGeometry(0.014, 0.045, 4, 10);
    cell.rotateX(Math.PI / 2);
    cell.translate(side * 0.047, cy + 0.004, 0.012);
    glow.push(painted(cell, BLUE));
  }
  return { body: mergePainted(body, 'plasma body'), glow: mergePainted(glow, 'plasma glow') };
}

function buildArc() {
  const body: BufferGeometry[] = [];
  const glow: BufferGeometry[] = [];
  const cy = MUZZLE.arc.y;
  grip(body, VIOLET_DARK, NAVY_DARK);
  // A chubby violet drum wound with copper.
  body.push(painted(along(new CylinderGeometry(0.058, 0.062, 0.1, 18, 1), cy, 0.0), VIOLET));
  const back = new SphereGeometry(0.06, 14, 8);
  back.scale(1, 1, 0.6);
  back.translate(0, cy, -0.05);
  body.push(painted(back, VIOLET_DARK));
  for (const z of [-0.026, 0.002, 0.03]) {
    const coil = new TorusGeometry(0.062, 0.0085, 8, 22);
    coil.translate(0, cy, z);
    body.push(painted(coil, COPPER));
  }
  const nose = new ConeGeometry(0.045, 0.05, 16, 1);
  body.push(painted(along(nose, cy, 0.075), VIOLET_DARK));
  // Two copper horns reaching forward and bending back towards each other, with a ball at each tip.
  for (const side of [1, -1]) {
    const low = new CylinderGeometry(0.011, 0.014, 0.1, 8, 1);
    low.rotateX(Math.PI / 2);
    low.rotateY(side * 0.38);
    low.translate(side * 0.062, cy, 0.092);
    const high = new CylinderGeometry(0.009, 0.011, 0.07, 8, 1);
    high.rotateX(Math.PI / 2);
    high.rotateY(-side * 0.32);
    high.translate(side * 0.07, cy, 0.165);
    body.push(painted(low, COPPER), painted(high, COPPER));
    const tip = new SphereGeometry(0.017, 10, 8);
    tip.translate(side * 0.059, cy, 0.2);
    glow.push(painted(tip, YELLOW));
  }
  // Glow: the spark between the horns and a round window on top.
  const spark = new SphereGeometry(1, 10, 8);
  spark.scale(0.026, 0.026, 0.03);
  spark.translate(0, cy, 0.135);
  glow.push(painted(spark, LILAC));
  const dome = new SphereGeometry(0.026, 12, 8);
  dome.scale(1, 0.7, 1);
  dome.translate(0, cy + 0.06, 0.0);
  glow.push(painted(dome, YELLOW));
  return { body: mergePainted(body, 'arc body'), glow: mergePainted(glow, 'arc glow') };
}

/** A weapon for one character's hand: a group with the two shared meshes and a `muzzle` marker at the tip. Never casts a dynamic shadow. */
export function createBlaster(kind: BlasterKind): { object: Group; muzzle: Object3D } {
  let p = parts.get(kind);
  if (!p) parts.set(kind, (p = kind === 'plasma' ? buildPlasma() : buildArc()));
  mats ??= {
    body: new MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0, emissive: '#141a3a', emissiveIntensity: 0.6 }),
    glow: new MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
  };
  const object = new Group();
  object.name = kind === 'plasma' ? 'PlasmaBlaster' : 'ArcBlaster';
  for (const [geometry, material] of [[p.body, mats.body], [p.glow, mats.glow]] as const) {
    const m = new Mesh(geometry, material);
    m.castShadow = m.receiveShadow = false;
    object.add(m);
  }
  object.scale.setScalar(SCALE);
  const muzzle = new Object3D();
  muzzle.position.set(0, MUZZLE[kind].y, MUZZLE[kind].z);
  object.add(muzzle);
  return { object, muzzle };
}
