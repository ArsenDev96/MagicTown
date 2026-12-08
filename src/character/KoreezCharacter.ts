import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector2,
  type Vector3,
} from 'three';
import { DEFAULT_LOOK, findItem, type CosmeticId, type Look } from '../../shared/cosmetics.ts';
import { SWING_DURATION_MS } from '../../shared/protocol';
import { SNOWBALLS } from '../../shared/snowballs.ts';
import { FLAME_EMIT } from '../fx/MagicFlames';
import { snowballGeometry, snowballMaterial } from '../fx/snowballArt';
import { BODY_PALETTES } from './cosmetics/bodyColors';
import { accessoryMaterials } from './cosmetics/kit';
import { ACCESSORY_SLOTS, accessoryModel } from './cosmetics/registry';
import { createFlameBlaster } from './FlameBlaster';
import { BODY_BASE_Y, BODY_H, bodyRadius, CHARACTER_SCALE, HIP_Y } from './koreezBody';
import type { PlayerState } from './PlayerState';
import { createWoodcutterAxe } from './WoodcutterAxe';

/**
 * Anything that can visualise a PlayerState. The procedural Koreez below is
 * the Phase 1 implementation; a GLB-based character can implement the same
 * interface later without changes to the controller or camera.
 */
export interface CharacterView {
  readonly object: Object3D;
  /** Walking speed (m/s) at which the walk cycle is at full strength. */
  walkSpeedRef: number;
  update(state: PlayerState, dt: number): void;
  setShadowCasting(enabled: boolean): void;
}

// Proportions (metres, before `CHARACTER_SCALE`): see koreezBody.ts (shared with the accessories).

interface Resources {
  /** Body shape; each body colour adds its own gradient on the same vertex buffers. */
  body: LatheGeometry;
  sphere: SphereGeometry;
  limb: CapsuleGeometry;
  smile: TorusGeometry;
  leafHalf: ShapeGeometry;
  stem: CylinderGeometry;
  shadowPlane: PlaneGeometry;
  matBody: MeshStandardMaterial;
  matEyeRim: MeshStandardMaterial;
  matIris: MeshStandardMaterial;
  matPupil: MeshStandardMaterial;
  matGlint: MeshBasicMaterial;
  matLeaf: MeshStandardMaterial;
  matStem: MeshStandardMaterial;
  matShadow: MeshBasicMaterial;
}

let shared: Resources | null = null;

/** Geometries and materials are created once and shared by every Koreez instance. */
function resources(): Resources {
  if (shared) return shared;

  // Body: lathe of the mango profile with a vertical peach → pink gradient.
  const pts: Vector2[] = [];
  const N = 28;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    pts.push(new Vector2(Math.max(0.0005, bodyRadius(t)), t * BODY_H));
  }
  const body = new LatheGeometry(pts, 40);

  // Leaf half: one side of a lens shape; mirrored for the other half.
  const leaf = new Shape();
  leaf.moveTo(0, 0);
  leaf.bezierCurveTo(0.05, 0.03, 0.085, 0.1, 0.0, 0.18);
  leaf.lineTo(0, 0);

  shared = {
    body,
    sphere: new SphereGeometry(1, 20, 14),
    limb: new CapsuleGeometry(1, 1, 4, 8),
    smile: new TorusGeometry(0.042, 0.009, 8, 20, Math.PI * 0.8),
    leafHalf: new ShapeGeometry(leaf, 8),
    stem: new CylinderGeometry(0.011, 0.014, 0.06, 6),
    shadowPlane: new PlaneGeometry(1, 1),
    matBody: new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.42,
      metalness: 0,
      // Slight self-illumination keeps the mascot peach (not brown) on its shaded side.
      emissive: '#ff8a66',
      emissiveIntensity: 0.22,
    }),
    matEyeRim: new MeshStandardMaterial({ color: '#fff0e8', roughness: 0.4, emissive: '#ffd6c8', emissiveIntensity: 0.45 }),
    matIris: new MeshStandardMaterial({ color: '#4a2a86', roughness: 0.2 }),
    matPupil: new MeshStandardMaterial({ color: '#120b1a', roughness: 0.06, metalness: 0.1 }),
    matGlint: new MeshBasicMaterial({ color: '#ffffff', fog: false }),
    matLeaf: new MeshStandardMaterial({ color: '#63bf3f', roughness: 0.42, side: DoubleSide }),
    matStem: new MeshStandardMaterial({ color: '#6c8f33', roughness: 0.6 }),
    matShadow: new MeshBasicMaterial({
      map: createBlobTexture(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  };
  return shared;
}

// --- Body colours (Phase 3.8) ------------------------------------------------------

/**
 * Body colour presets (cosmetics/bodyColors.ts). Every preset keeps the original look: the same
 * vertical gradient positions, shading and proportions, with its own colours. Geometry buffers are
 * shared: only the colour attribute and a few material colours differ.
 */
const GRADIENT_T = [0, 0.32, 0.6, 0.84, 1] as const;

interface Variant {
  body: BufferGeometry;
  matBody: MeshStandardMaterial;
  matArm: MeshStandardMaterial;
  matLeg: MeshStandardMaterial;
  matFoot: MeshStandardMaterial;
  matMouth: MeshStandardMaterial;
}

const variants = new Map<string, Variant>();

/** Shared geometry/materials for one body colour; created once, reused by every character of that colour. */
function variant(id: CosmeticId<'body'>): Variant {
  let v = variants.get(id);
  if (v) return v;
  const r = resources();
  const pal = BODY_PALETTES[id] ?? BODY_PALETTES.original;
  const body = new BufferGeometry();
  body.setIndex(r.body.index);
  for (const name of ['position', 'normal', 'uv']) body.setAttribute(name, r.body.getAttribute(name));
  const stops = pal.stops.map((hex) => new Color(hex));
  const pos = r.body.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new Color();
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / BODY_H;
    let k = 0;
    while (k < stops.length - 2 && t > GRADIENT_T[k + 1]) k++;
    c.copy(stops[k]).lerp(stops[k + 1], Math.min(1, Math.max(0, (t - GRADIENT_T[k]) / (GRADIENT_T[k + 1] - GRADIENT_T[k]))));
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  body.setAttribute('color', new BufferAttribute(colors, 3));
  const matBody = r.matBody.clone(); // same shader program; only uniforms differ
  matBody.emissive.set(pal.emissive);
  matBody.emissiveIntensity = pal.emissiveIntensity;
  const limb = (color: string) => new MeshStandardMaterial({ color, roughness: 0.55 });
  v = {
    body,
    matBody,
    matArm: limb(pal.arm),
    matLeg: limb(pal.leg),
    matFoot: limb(pal.foot),
    matMouth: new MeshStandardMaterial({ color: pal.mouth, roughness: 0.6 }),
  };
  variants.set(id, v);
  return v;
}

/** Margin above an accessory's resting top (body-local m) for bobbing, hops and the jump stretch. */
const TOP_STRETCH = 1.09;
const TOP_BOB = 0.07;

function createBlobTexture(): CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(20,12,24,0.55)');
  g.addColorStop(0.45, 'rgba(20,12,24,0.32)');
  g.addColorStop(1, 'rgba(20,12,24,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function mesh(geo: Mesh['geometry'], mat: MeshStandardMaterial | MeshBasicMaterial, shadow = true): Mesh {
  const m = new Mesh(geo, mat);
  m.castShadow = shadow;
  m.receiveShadow = false;
  return m;
}

const damp = (a: number, b: number, rate: number, dt: number) => a + (b - a) * (1 - Math.exp(-rate * dt));

// --- Axe swing (Phase 3.0) ------------------------------------------------------

/** Landing squash length (s). */
const LAND_TIME = 0.22;
/** Swing length (s). */
export const SWING_DURATION = SWING_DURATION_MS / 1000;
/** Axe angle in the hand at rest (rad about the arm's X axis): handle up and a little forward, blade facing forward. */
const AXE_REST = 0.5;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Piecewise curve through [u, value] keys with eased segments. `keys` is a flat list
 * u0, v0, u1, v1, … (ascending u); no allocation per call.
 */
function curve(keys: readonly number[], u: number): number {
  if (u <= keys[0]) return keys[1];
  for (let i = 2; i < keys.length; i += 2) {
    if (u <= keys[i]) return keys[i - 1] + (keys[i + 1] - keys[i - 1]) * smooth(keys[i - 2], keys[i], u);
  }
  return keys[keys.length - 1];
}

// Swing keyframes over normalised time u ∈ [0, 1]:
//   0 – 0.36 wind-up (arm up and back, body leans back and twists, small hop)
//   0.36 – 0.5 quick chop down in front
//   0.5 – 0.62 impact: squash, squint, little rebound
//   0.62 – 0.95 recovery back into the current idle/walk pose
/** Right-arm pitch (absolute; negative raises the arm forward/up). */
const K_ARM = [0, -1.1, 0.36, -3.3, 0.5, -0.75, 0.56, -0.95, 0.62, -0.85];
/** Axe angle in the hand: tilts back in the wind-up, snaps forward on the chop. */
const K_WRIST = [0, AXE_REST, 0.36, 0.9, 0.5, 2.5, 0.62, 2.4];
/** Right-arm outward splay (absolute). */
const K_SPLAY = [0, -0.42, 0.36, -0.36, 0.5, -0.3];
/** Body pitch / twist / height offsets (added on top of the walk cycle). */
const K_LEAN = [0, 0, 0.36, -0.13, 0.5, 0.2, 0.62, 0.15, 0.95, 0];
const K_TWIST = [0, 0, 0.36, 0.2, 0.5, -0.12, 0.7, -0.08, 0.95, 0];
const K_HOP = [0, 0, 0.3, 0.03, 0.48, -0.012, 0.6, -0.008, 0.85, 0];
/** Squash at the impact (0 – 1). */
const K_SQUASH = [0.44, 0, 0.5, 1, 0.66, 0];

// --- Flame Blaster (Phase 3.6) ---------------------------------------------------

/** Time (s) to swap the axe for the gadget or back: the old one shrinks away, the new one pops in. */
const GADGET_SWAP = 0.36;
/** Gadget angle in the hand at rest: grip up, nozzle forward and a little down. */
const BLASTER_REST = 0.22;
/** Aiming pose: right-arm pitch (arm raised forward, a little below level) and outward splay. */
const AIM_ARM = -1.3;
const AIM_SPLAY = -0.16;
/** Nozzle pitch while aiming (total of arm and hand; negative = slightly upward). */
const AIM_PITCH = -0.04;
/** Hand turn while aiming, so the nozzle points straight ahead rather than out to the side. */
const AIM_YAW = 0.17;

// --- Snowballs (Phase 3.10) ---------------------------------------------------------

/** What the right hand holds: the Flame Blaster wins, then a snowball while any are carried, else the axe. */
export type HeldItem = 'axe' | 'blaster' | 'snowball';
/** Overhand throw length (s). The snowball leaves the hand at RELEASE_U. */
export const THROW_DURATION = 0.42;
const RELEASE_U = SNOWBALLS.releaseMs / 1000 / THROW_DURATION;
// Throw keyframes over u ∈ [0, 1]: quick wind-up (arm up and back, body twists away), the arm
// whips forward through the release, follow-through down in front, then recovery.
const K_THROW_ARM = [0, -0.9, 0.17, -3.0, RELEASE_U, -1.55, 0.42, -0.45, 0.6, -0.65];
const K_THROW_SPLAY = [0, -0.42, 0.17, -0.62, RELEASE_U, -0.3, 0.6, -0.36];
const K_THROW_TWIST = [0, 0, 0.17, 0.38, 0.34, -0.26, 0.62, -0.1, 1, 0];
const K_THROW_LEAN = [0, 0, 0.17, -0.12, 0.34, 0.17, 0.62, 0.06, 1, 0];

export class KoreezCharacter implements CharacterView {
  readonly object = new Group();
  walkSpeedRef = 4.2;
  /** Sprinting speed (m/s): the sprint pose (longer strides, lean) is full strength here. */
  sprintSpeedRef = 6.5;

  private readonly scaled = new Group();
  private readonly bodyPivot = new Group();
  private readonly eyes: Group[] = [];
  private readonly leafPivot = new Group();
  private readonly armL = new Group();
  private readonly armR = new Group();
  /** Holds the axe in the right hand; rotates for the swing's wrist snap. */
  private readonly axePivot = new Group();
  /** Holds the Flame Blaster in the same hand (built on first use). */
  private readonly blasterPivot = new Group();
  private nozzle: Object3D | null = null;
  /** Holds a snowball in the same hand (Phase 3.10, built on first use). */
  private readonly snowballPivot = new Group();
  private snowballMesh: Mesh | null = null;
  /**
   * Item in hand (popping in, or fully in once `swap` reaches 1) and the one shrinking away during a
   * swap. `swap` 0 → 0.5: the old item shrinks; 0.5 → 1: the new one pops in.
   */
  private held: HeldItem = 'axe';
  private prevHeld: HeldItem = 'axe';
  private swap = 1;
  /** How far the arm is raised into the aiming pose (eased; follows the flame puffs). */
  private aim = 0;
  private down = false;
  private readonly legL = new Group();
  private readonly legR = new Group();
  private readonly shadowBlob: Mesh;
  private readonly casters: Mesh[] = [];
  /** Meshes recoloured by `setBody` (body, smile, arms/hands, shins, feet). */
  private readonly bodyMesh: Mesh;
  private readonly smileMesh: Mesh;
  private readonly armMeshes: Mesh[] = [];
  private readonly legMeshes: Mesh[] = [];
  private readonly footMeshes: Mesh[] = [];
  /** Appearance (Phase 3.8): what is worn now, and the meshes of each accessory slot. */
  private readonly look: Look = { ...DEFAULT_LOOK };
  private readonly worn = new Map<string, Mesh[]>();
  private shadows = true;
  /** Highest point of the worn accessories above the feet (m), with room for the animations; 0 = none. */
  accessoryTop = 0;

  /**
   * Sound cues (Phase 3.11), counted by the animation itself so the sounds match what is drawn,
   * for the local and remote characters alike: a foot meets the ground (twice per stride cycle,
   * while walking on the ground), a jump takes off, the character lands (`landSpeed`: m/s down).
   * Listeners compare the counters with the last values they saw.
   */
  steps = 0;
  jumps = 0;
  landings = 0;
  landSpeed = 0;
  private stepIndex = 0;
  private phase = 0;
  private walk = 0;
  /** Jump / sprint animation state (Phase 3.2). */
  private air = 0;
  private sprint = 0;
  private wasAirborne = false;
  private lastVy = 0;
  private lastCrouch = 0;
  private takeoffT = 1e3;
  private takeoffKick = 0;
  private landT = 1e3;
  private landAmp = 0;
  private time = 0;
  private idleTime = 0;
  private nextBlink = 2.5;
  private blink = 0;

  constructor() {
    const r = resources();
    this.object.name = 'Koreez';
    this.scaled.scale.setScalar(CHARACTER_SCALE);
    this.object.add(this.scaled);

    // Body pivot sits at the bottom of the body so lean/waddle rotate around the hips.
    this.bodyPivot.position.y = BODY_BASE_Y;
    this.scaled.add(this.bodyPivot);
    const v = variant('original');
    this.bodyMesh = mesh(v.body, v.matBody);
    this.bodyPivot.add(this.track(this.bodyMesh));

    // Eyes.
    for (const side of [-1, 1]) {
      const t = 0.6;
      const x = side * 0.102;
      const rr = bodyRadius(t);
      const z = Math.sqrt(Math.max(0, rr * rr - x * x)) - 0.012;
      const eye = new Group();
      eye.position.set(x, t * BODY_H, z);
      eye.rotation.y = Math.atan2(x, z);
      const rim = mesh(r.sphere, r.matEyeRim, false);
      rim.scale.set(0.09, 0.094, 0.04);
      const iris = mesh(r.sphere, r.matIris, false);
      iris.scale.set(0.077, 0.08, 0.042);
      iris.position.set(0, -0.004, 0.006);
      const pupil = mesh(r.sphere, r.matPupil, false);
      pupil.scale.set(0.071, 0.074, 0.044);
      pupil.position.set(0, 0.002, 0.009);
      const glint = mesh(r.sphere, r.matGlint, false);
      glint.scale.setScalar(0.021);
      glint.position.set(-0.022, 0.026, 0.05);
      const glint2 = mesh(r.sphere, r.matGlint, false);
      glint2.scale.setScalar(0.009);
      glint2.position.set(0.024, -0.024, 0.05);
      eye.add(rim, iris, pupil, glint, glint2);
      this.eyes.push(eye);
      this.bodyPivot.add(eye);
    }

    // Smile: lower arc of a torus.
    const smile = mesh(r.smile, v.matMouth, false);
    this.smileMesh = smile;
    const mouthT = 0.46;
    smile.position.set(0, mouthT * BODY_H + 0.036, bodyRadius(mouthT) - 0.004);
    smile.rotation.z = Math.PI + Math.PI * 0.1;
    this.bodyPivot.add(smile);

    // Leaf + stem on top, tilted to the side like the logo.
    this.leafPivot.position.set(0.02, BODY_H - 0.012, 0);
    this.leafPivot.rotation.set(0.15, 0.5, -0.55);
    const stem = mesh(r.stem, r.matStem);
    stem.position.y = 0.02;
    const halfA = mesh(r.leafHalf, r.matLeaf);
    halfA.position.y = 0.035;
    halfA.rotation.y = -0.38;
    const halfB = mesh(r.leafHalf, r.matLeaf);
    halfB.position.y = 0.035;
    halfB.scale.x = -1;
    halfB.rotation.y = 0.38;
    this.leafPivot.add(this.track(stem), this.track(halfA), this.track(halfB));
    this.bodyPivot.add(this.leafPivot);

    // Arms: pivot at shoulder, hanging down.
    const shoulderT = 0.4;
    for (const [arm, side] of [[this.armL, 1], [this.armR, -1]] as const) {
      arm.position.set(side * (bodyRadius(shoulderT) - 0.03), shoulderT * BODY_H, 0);
      const upper = mesh(r.limb, v.matArm);
      upper.scale.set(0.026, 0.085, 0.026);
      upper.position.y = -0.11;
      const hand = mesh(r.sphere, v.matArm);
      hand.scale.setScalar(0.042);
      hand.position.y = -0.21;
      this.armMeshes.push(upper, hand);
      arm.add(this.track(upper), this.track(hand));
      this.bodyPivot.add(arm);
    }

    // Woodcutter axe in the right hand (shared geometry/material; never casts a shadow).
    this.axePivot.position.set(0, -0.21, 0.004);
    this.axePivot.rotation.set(AXE_REST, 0, 0.5); // z: undo the arm's outward splay so the handle stays clear of the body
    this.axePivot.add(createWoodcutterAxe());
    this.armR.add(this.axePivot);
    // Flame Blaster (Phase 3.6) in the same hand, hidden until the power-up is picked up.
    this.blasterPivot.position.copy(this.axePivot.position);
    this.blasterPivot.rotation.set(BLASTER_REST, 0, 0.42);
    this.blasterPivot.visible = false;
    this.armR.add(this.blasterPivot);
    // Snowball (Phase 3.10) cupped in the same hand, a little in front of it.
    this.snowballPivot.position.set(0, -0.255, 0.03);
    this.snowballPivot.visible = false;
    this.armR.add(this.snowballPivot);

    // Legs: pivot at hip, rounded feet.
    for (const [leg, side] of [[this.legL, 1], [this.legR, -1]] as const) {
      leg.position.set(side * 0.1, HIP_Y, 0);
      const shin = mesh(r.limb, v.matLeg);
      shin.scale.set(0.028, 0.1, 0.028);
      shin.position.y = -0.12;
      const foot = mesh(r.sphere, v.matFoot);
      foot.scale.set(0.055, 0.032, 0.08);
      foot.position.set(0, -0.245, 0.025);
      this.legMeshes.push(shin);
      this.footMeshes.push(foot);
      leg.add(this.track(shin), this.track(foot));
      this.scaled.add(leg);
    }

    // Soft contact shadow, always on (cheap; grounds the character on all presets).
    this.shadowBlob = new Mesh(r.shadowPlane, r.matShadow);
    this.shadowBlob.rotation.x = -Math.PI / 2;
    this.shadowBlob.position.y = 0.012;
    this.shadowBlob.scale.setScalar(0.95);
    this.shadowBlob.renderOrder = 1;
    this.object.add(this.shadowBlob);
  }

  private track(m: Mesh): Mesh {
    this.casters.push(m);
    return m;
  }

  /** Switches the body colour. Swaps shared resources only; nothing is rebuilt. */
  setBody(id: CosmeticId<'body'>): void {
    if (id === this.look.body || !findItem('body', id)) return;
    this.look.body = id;
    const v = variant(id);
    this.bodyMesh.geometry = v.body;
    this.bodyMesh.material = v.matBody;
    this.smileMesh.material = v.matMouth;
    for (const m of this.armMeshes) m.material = v.matArm;
    for (const m of this.legMeshes) m.material = v.matLeg;
    for (const m of this.footMeshes) m.material = v.matFoot;
  }

  /**
   * Shows an appearance (Phase 3.8). Only slots that changed are touched: their accessory meshes
   * are swapped (geometry and materials are shared, built once per item); nothing else is rebuilt.
   */
  setAppearance(look: Look): void {
    this.setBody(look.body);
    let changed = false;
    for (const slot of ACCESSORY_SLOTS) {
      if (look[slot] === this.look[slot]) continue;
      changed = true;
      (this.look as Record<string, string>)[slot] = look[slot];
      for (const m of this.worn.get(slot) ?? []) m.removeFromParent();
      this.worn.delete(slot);
      const item = accessoryModel(slot, look[slot] as never);
      if (!item) continue;
      const mats = accessoryMaterials();
      const meshes: Mesh[] = [];
      const add = (parent: Object3D, geo: BufferGeometry | undefined, mat: MeshStandardMaterial) => {
        if (!geo) return;
        const m = new Mesh(geo, mat);
        m.castShadow = this.shadows;
        m.receiveShadow = false;
        m.name = `${slot}:${look[slot]}`;
        parent.add(m);
        meshes.push(m);
      };
      add(this.bodyPivot, item.model.cloth, mats.cloth);
      add(this.bodyPivot, item.model.shiny, mats.shiny);
      add(this.armL, item.model.sleeve, mats.cloth);
      add(this.armR, item.model.sleeve, mats.cloth);
      this.worn.set(slot, meshes);
    }
    if (!changed) return;
    // The leaf would poke through some hats: hidden while one of those is worn.
    this.leafPivot.visible = !accessoryModel('hat', this.look.hat)?.def.hidesLeaf;
    let top = -Infinity;
    for (const meshes of this.worn.values()) {
      for (const m of meshes) {
        if (m.parent !== this.bodyPivot) continue;
        m.geometry.boundingBox ?? m.geometry.computeBoundingBox();
        top = Math.max(top, m.geometry.boundingBox!.max.y);
      }
    }
    this.accessoryTop = top > -Infinity ? (BODY_BASE_Y + TOP_BOB + top * TOP_STRETCH) * CHARACTER_SCALE : 0;
  }

  /** The appearance shown now (a copy). */
  get appearance(): Look {
    return { ...this.look };
  }

  setShadowCasting(enabled: boolean): void {
    this.shadows = enabled;
    for (const m of this.casters) m.castShadow = enabled;
    for (const meshes of this.worn.values()) for (const m of meshes) m.castShadow = enabled;
  }

  /**
   * Flame Blaster nozzle in world space: its tip and the direction the flame comes out (unit).
   * False when the gadget is not in hand. Uses the pose from the latest `update`.
   */
  flameOrigin(pos: Vector3, dir: Vector3): boolean {
    if (!this.nozzle || !this.blasterPivot.visible || this.held !== 'blaster' || this.swap < 0.75 || this.down) return false;
    this.nozzle.updateWorldMatrix(true, false);
    const e = this.nozzle.matrixWorld.elements;
    pos.set(e[12], e[13], e[14]);
    dir.set(e[8], e[9], e[10]).normalize();
    return true;
  }

  /** Which accessory is in hand (tests and debugging). */
  get accessory(): HeldItem | 'swapping' {
    return this.swap < 1 ? 'swapping' : this.held;
  }

  /**
   * Swaps what the hand holds (shrink the old item, then pop the new one in with a little overshoot):
   * the Flame Blaster while it lasts, else a snowball while any are carried (and until a throw that
   * used the last one has finished), else the axe.
   */
  private updateItems(state: PlayerState, dt: number): void {
    const throwing = this.held === 'snowball' && state.throwTime < THROW_DURATION;
    const target: HeldItem = state.blaster > 0 ? 'blaster' : state.snowballs > 0 || throwing ? 'snowball' : 'axe';
    if (target !== this.held) {
      if (this.swap < 0.5 && target === this.prevHeld) this.swap = 1; // changed its mind while the old one was shrinking
      else if (this.swap >= 0.5) { this.prevHeld = this.held; this.swap = 0; }
      this.held = target;
    }
    if (this.swap < 1) {
      // Knocked out (hidden): swap at once instead of animating unseen.
      this.swap = state.down ? 1 : Math.min(1, this.swap + dt / GADGET_SWAP);
      if (this.swap >= 1) this.prevHeld = this.held;
    }
    if ((this.held === 'blaster' || this.prevHeld === 'blaster') && !this.nozzle) {
      const b = createFlameBlaster();
      this.blasterPivot.add(b.object);
      this.nozzle = b.nozzle;
    }
    if ((this.held === 'snowball' || this.prevHeld === 'snowball') && !this.snowballMesh) {
      this.snowballMesh = new Mesh(snowballGeometry(), snowballMaterial());
      this.snowballMesh.scale.setScalar(SNOWBALLS.radius / CHARACTER_SCALE);
      this.snowballMesh.castShadow = false;
      this.snowballPivot.add(this.snowballMesh);
    }
    const pop = smooth(0.5, 1, this.swap);
    const popIn = pop + 0.25 * Math.sin(pop * Math.PI); // swells a little past full size, then settles
    const shrink = 1 - smooth(0, 0.5, this.swap);
    const scaleOf = (item: HeldItem) => (item === this.held ? popIn : item === this.prevHeld ? shrink : 0);
    for (const [item, pivot] of [['axe', this.axePivot], ['blaster', this.blasterPivot], ['snowball', this.snowballPivot]] as const) {
      const k = scaleOf(item);
      pivot.visible = k > 0.001;
      pivot.scale.setScalar(Math.max(0.001, k));
    }
  }

  update(state: PlayerState, dt: number): void {
    // Knockout game: hidden while knocked out; blinks during spawn protection.
    this.object.visible = !state.down && !(state.protectTime > 0 && Math.floor(state.protectTime * 8) % 2 === 1);
    this.object.position.set(state.position.x, state.position.y, state.position.z);
    this.object.rotation.y = state.yaw;

    const speed = Math.hypot(state.velocity.x, state.velocity.z);
    // Jump state (Phase 3.2), tracked by the view itself so remote players animate the same way.
    const airborne = state.airborne;
    if (airborne && !this.wasAirborne) {
      // Takeoff. The local player already crouched (state.crouch); remote players get a quick
      // squash here instead, since the crouch happens before their first airborne message.
      this.takeoffKick = this.lastCrouch > 0 ? 0 : 1;
      this.takeoffT = 0;
      if (state.vy > 1) this.jumps++; // a jump, not stepping off a ledge
    }
    if (!airborne && this.wasAirborne) {
      this.landT = 0;
      this.landAmp = Math.min(1, Math.max(0.35, -this.lastVy / 6)); // harder landings squash more
      this.landSpeed = Math.max(0, -this.lastVy);
      this.landings++;
    }
    this.wasAirborne = airborne;
    this.lastVy = state.vy;
    this.lastCrouch = state.crouch;
    this.takeoffT += dt;
    this.landT += dt;
    this.air = damp(this.air, airborne ? 1 : 0, airborne ? 16 : 14, dt);

    // Sprint factor 0..1 from speed (walking speed → sprinting speed).
    const sprintTarget = Math.min(1, Math.max(0, (speed - this.walkSpeedRef - 0.2) / (this.sprintSpeedRef - this.walkSpeedRef - 0.2)));
    this.sprint = damp(this.sprint, sprintTarget, 8, dt);
    const sp = this.sprint;

    this.walk = damp(this.walk, airborne ? 0 : Math.min(1, speed / this.walkSpeedRef), 10, dt);
    // One stride cycle (two steps) per ~1.1 m travelled (longer strides when sprinting, so the
    // cadence rises ~1.3x rather than 1.55x): feet don't slide. Legs pause in the air.
    if (!airborne) this.phase = (this.phase + (speed * dt * Math.PI * 2) / (1.1 + 0.35 * sp)) % (Math.PI * 200);
    // A foot is planted at the low point of the bob (phase = π/2 + kπ): one footstep per crossing.
    const stepIndex = Math.floor(this.phase / Math.PI - 0.5);
    if (stepIndex !== this.stepIndex) {
      this.stepIndex = stepIndex;
      if (!airborne && !state.down && speed > 0.6 && this.walk > 0.3) this.steps++;
    }
    this.time += dt;
    this.down = state.down;
    this.updateItems(state, dt);
    // With the Flame Blaster in hand the click puffs a flame (aiming pose) instead of a chop.
    const holding = this.held === 'blaster' && this.swap >= 0.5;
    const puffing = holding && state.swingTime < FLAME_EMIT;
    this.aim = damp(this.aim, puffing ? 1 : 0, puffing ? 18 : 7, dt);
    const swingU = state.swingTime / SWING_DURATION;
    const swinging = swingU < 1 && !holding;
    // Snowball throw (Phase 3.10): only with a snowball in hand.
    const throwU = state.throwTime / THROW_DURATION;
    const throwingNow = throwU < 1 && this.held === 'snowball';
    this.idleTime = speed < 0.05 && !swinging && !throwingNow && !airborne ? this.idleTime + dt : 0;

    const w = this.walk;
    const s = Math.sin(this.phase);
    const bob = Math.abs(Math.cos(this.phase)) * 0.045 * w * (1 + 0.4 * sp);
    const breathe = Math.sin(this.time * 2.4) * (1 - w) * (1 - this.air);

    const legAmp = 0.7 * (1 + 0.25 * sp);
    this.legL.rotation.x = s * legAmp * w;
    this.legR.rotation.x = -s * legAmp * w;

    this.bodyPivot.position.y = BODY_BASE_Y + bob;
    this.bodyPivot.rotation.x = 0.13 * w + 0.12 * sp; // subtle extra forward lean when sprinting
    this.bodyPivot.rotation.z = s * 0.07 * w;
    this.bodyPivot.scale.set(1 - breathe * 0.008, 1 + breathe * 0.018, 1 - breathe * 0.008);

    // Arms swing opposite to legs (wider when sprinting); gentle sway when idle.
    const armAmp = 0.8 * (1 + 0.3 * sp);
    const sway = Math.sin(this.time * 1.6) * 0.06 * (1 - w);
    this.armL.rotation.x = -s * armAmp * w;
    this.armR.rotation.x = s * armAmp * w;
    this.armL.rotation.z = 0.42 + sway;
    this.armR.rotation.z = -0.42 - sway;

    // Occasional friendly wave after standing still for a while.
    if (this.idleTime > 4) {
      const cyc = (this.idleTime - 4) % 9;
      if (cyc < 2.2) {
        const env = Math.sin((cyc / 2.2) * Math.PI);
        const e = Math.min(1, env * 1.6);
        this.armL.rotation.z = 0.42 + e * 2.1 + Math.sin(this.time * 11) * 0.28 * e;
      }
    }

    this.leafPivot.rotation.z = -0.55 + Math.sin(this.time * 2.3) * 0.06 + Math.sin(this.phase * 2) * 0.14 * w;
    this.axePivot.rotation.x = AXE_REST;
    this.blasterPivot.rotation.set(BLASTER_REST, 0, 0.42);

    // In the air: arms lift outward a little, one foot forward and one back, a small paddle;
    // the body stretches while rising and relaxes on the way down.
    const air = this.air;
    if (air > 0.001) {
      const paddle = Math.sin(this.time * 9) * 0.12;
      this.armL.rotation.z += (0.42 + 0.75 + paddle - this.armL.rotation.z) * air;
      this.armR.rotation.z += (-0.42 - 0.75 - paddle - this.armR.rotation.z) * air;
      this.armL.rotation.x += (-0.25 - this.armL.rotation.x) * air;
      this.armR.rotation.x += (-0.25 - this.armR.rotation.x) * air;
      this.legL.rotation.x += (-0.35 + paddle - this.legL.rotation.x) * air;
      this.legR.rotation.x += (0.25 - paddle - this.legR.rotation.x) * air;
      const rise = Math.max(-0.4, Math.min(1, state.vy / 6)) * air;
      this.bodyPivot.scale.y += 0.09 * rise;
      this.bodyPivot.scale.x -= 0.045 * rise;
      this.bodyPivot.scale.z -= 0.045 * rise;
      this.leafPivot.rotation.z -= 0.25 * rise; // the leaf trails behind the motion
    }

    // Squash: crouch before takeoff, a quick kick at takeoff (remote), and on landing.
    const crouch = state.crouch > 0 ? 1 : 0;
    const kick = this.takeoffKick * Math.max(0, 1 - this.takeoffT / 0.08);
    const lt = this.landT / LAND_TIME;
    const land = lt < 1 ? this.landAmp * Math.sin(Math.min(1, lt * 4) * Math.PI * 0.5) * (1 - lt) * (1 - lt) : 0;
    const squash = Math.max(crouch, kick, land);
    if (squash > 0) {
      this.bodyPivot.scale.y -= 0.13 * squash;
      this.bodyPivot.scale.x += 0.08 * squash;
      this.bodyPivot.scale.z += 0.08 * squash;
      this.bodyPivot.position.y -= 0.035 * squash;
      this.armL.rotation.z += 0.25 * squash;
      this.armR.rotation.z -= 0.25 * squash;
      this.leafPivot.rotation.z += 0.3 * land;
    }

    // Axe swing: blends the right arm from its idle/walk pose into the chop and back, and adds
    // a lean, twist, hop and squash on top of the body animation. Legs keep walking.
    let squint = false;
    if (swinging) {
      const u = swingU;
      const k = smooth(0, 0.2, u) * (1 - smooth(0.62, 0.95, u)); // arm blend weight
      this.armR.rotation.x += (curve(K_ARM, u) - this.armR.rotation.x) * k;
      this.armR.rotation.z += (curve(K_SPLAY, u) - this.armR.rotation.z) * k;
      this.axePivot.rotation.x = AXE_REST + (curve(K_WRIST, u) - AXE_REST) * k;
      this.bodyPivot.rotation.x += curve(K_LEAN, u);
      this.bodyPivot.rotation.y = curve(K_TWIST, u);
      this.bodyPivot.position.y += curve(K_HOP, u);
      const q = curve(K_SQUASH, u);
      this.bodyPivot.scale.x += q * 0.045;
      this.bodyPivot.scale.z += q * 0.045;
      this.bodyPivot.scale.y -= q * 0.075;
      this.leafPivot.rotation.z += q * 0.35;
      squint = q > 0.4;
    } else if (!throwingNow) {
      this.bodyPivot.rotation.y = 0;
    }

    // Overhand snowball throw: the arm winds up behind the head, whips forward through the release
    // and follows through; the body twists into it. The snowball leaves the hand at the release and
    // a new one appears in the hand at the end (if any are left).
    if (throwingNow) {
      const u = throwU;
      const k = smooth(0, 0.1, u) * (1 - smooth(0.6, 1, u));
      this.armR.rotation.x += (curve(K_THROW_ARM, u) - this.armR.rotation.x) * k;
      this.armR.rotation.z += (curve(K_THROW_SPLAY, u) - this.armR.rotation.z) * k;
      this.bodyPivot.rotation.y = curve(K_THROW_TWIST, u);
      this.bodyPivot.rotation.x += curve(K_THROW_LEAN, u);
      if (u >= RELEASE_U && this.snowballPivot.visible) {
        const again = state.snowballs > 0 ? smooth(0.72, 1, u) : 0;
        this.snowballPivot.visible = again > 0.001;
        this.snowballPivot.scale.setScalar(Math.max(0.001, again * this.snowballPivot.scale.x));
      }
    }

    // Flame Blaster puff: the right arm comes up to point the gadget forward, which stays level
    // in the hand, with a playful little shake while the flame comes out and a slight lean back.
    const a = this.aim;
    if (a > 0.001) {
      const shake = puffing ? Math.sin(this.time * 32) * 0.035 : 0;
      this.armR.rotation.x += (AIM_ARM + shake - this.armR.rotation.x) * a;
      this.armR.rotation.z += (AIM_SPLAY - this.armR.rotation.z) * a;
      this.blasterPivot.rotation.x = BLASTER_REST + (AIM_PITCH - AIM_ARM - BLASTER_REST) * a;
      this.blasterPivot.rotation.y = AIM_YAW * a;
      this.blasterPivot.rotation.z = 0.42 + (-AIM_SPLAY - 0.42) * a;
      this.bodyPivot.rotation.x -= 0.06 * a;
      this.bodyPivot.position.y += Math.abs(shake) * 0.12 * a;
    }

    // Blinking.
    this.nextBlink -= dt;
    if (this.nextBlink <= 0) {
      this.blink = 0.14;
      this.nextBlink = 2.5 + Math.random() * 3;
    }
    this.blink = Math.max(0, this.blink - dt);
    const lid = this.blink > 0 ? 0.12 : squint || land > 0.5 ? 0.45 : 1;
    for (const e of this.eyes) e.scale.y = lid;

    // Contact shadow stays on the ground and shrinks with height while jumping.
    const height = Math.max(0, state.position.y - state.ground);
    const shadowScale = (0.95 - bob * 2) * (1 - Math.min(0.45, height * 0.35));
    this.shadowBlob.position.y = 0.012 - height;
    this.shadowBlob.scale.set(shadowScale, shadowScale, 1);
  }
}
