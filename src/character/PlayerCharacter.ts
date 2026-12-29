import {
  CanvasTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type BufferGeometry,
  type Material,
  type MeshStandardMaterial,
  type Object3D,
  type Vector3,
} from 'three';
import { DEFAULT_LOOK, findItem, normalizeLook, type Look, type SpeciesId } from '../../shared/cosmetics.ts';
import { PRIMARIES, STOMP, type PrimaryId } from '../../shared/abilities.ts';
import { SWING_DURATION_MS } from '../../shared/protocol';
import { SNOWBALLS } from '../../shared/snowballs.ts';
import { FLAME_EMIT } from '../fx/MagicFlames';
import { snowballGeometry, snowballMaterial } from '../fx/snowballArt';
import { createEnergyOrb, createTeamMarker, setTeamMarker } from '../fx/speciesArt';
import type { TeamId } from '../../shared/modes.ts';
import { accessoryMaterials, glowMaterial } from './cosmetics/kit';
import { ACCESSORY_SLOTS, accessoryModel, SLOT_ANCHOR, type AccessorySlot } from './cosmetics/registry';
import { createFlameBlaster } from './FlameBlaster';
import type { PlayerState } from './PlayerState';
import { createBlaster, type BlasterKind } from './SurvivalWeapons';
import { buildAlien } from './species/alienRig';
import { GESTURES, newGesturePose, type GestureId } from './gestures';
import { CHARACTER_SCALE, FRAMES } from './species/anatomy';
import { HORN_ROOT, hornModel } from './species/horns';
import type { Detail } from './species/rigKit';
import type { RigGeometry } from './species/rigTypes';
import { buildZombie } from './species/zombieRig';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Anything that can visualise a PlayerState. The procedural characters below are the Phase 3.12
 * implementation; a GLB-based character can implement the same interface later without changes
 * to the controller or camera.
 */
export interface CharacterView {
  readonly object: Object3D;
  /** Walking speed (m/s) at which the walk cycle is at full strength. */
  walkSpeedRef: number;
  update(state: PlayerState, dt: number): void;
  setShadowCasting(enabled: boolean): void;
}

// --- Shared resources ----------------------------------------------------------------

interface Resources {
  /** Body, limbs, lids, brows and horns: vertex-coloured, softly self-lit (one shader program). */
  skin: MeshStandardMaterial;
  /** Eyeballs and irises: glossy. */
  gloss: MeshStandardMaterial;
  glint: MeshBasicMaterial;
  shadowPlane: PlaneGeometry;
  matShadow: MeshBasicMaterial;
}

let shared: Resources | null = null;

function resources(): Resources {
  if (shared) return shared;
  shared = {
    skin: glowMaterial(0.5, 0, 0.2),
    gloss: glowMaterial(0.12, 0, 0.28),
    glint: new MeshBasicMaterial({ color: '#ffffff', fog: false }),
    shadowPlane: new PlaneGeometry(1, 1),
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

// --- Geometry detail (graphics preset) ------------------------------------------------

let detailLevel: Detail = 'medium';
let detailVersion = 0;

/**
 * Character geometry detail for the graphics preset (Low / Medium / High). Characters switch to it
 * on their next update; each detail level is built once per species and colour, then shared.
 */
export function setCharacterDetail(level: Detail): void {
  if (level === detailLevel) return;
  detailLevel = level;
  detailVersion++;
}

export const characterDetail = () => detailLevel;

const rigs = new Map<string, RigGeometry>();

function rigGeometry(species: SpeciesId, detail: Detail, color: string): RigGeometry {
  const key = `${species}:${detail}:${color}`;
  let g = rigs.get(key);
  if (!g) {
    g = species === 'zombie' ? buildZombie(detail, color) : buildAlien(detail, color);
    rigs.set(key, g);
  }
  return g;
}

/**
 * Far-detail geometry (crowds far from the camera): a body part merged with what is worn on it, keyed by the rig and the worn
 * parts. Built once per look and detail level, shared by every character wearing it (a crowd of bots shares one per part).
 * The parts are copied, never changed. Null when they cannot be merged (that part then stays as it is near).
 */
const farGeometries = new Map<string, BufferGeometry | null>();

function farGeometry(key: string, parts: BufferGeometry[]): BufferGeometry | null {
  let g = farGeometries.get(key);
  if (g !== undefined) return g;
  g = mergeGeometries(parts, false) ?? null;
  if (g) {
    g.computeBoundingBox();
    g.computeBoundingSphere();
  }
  farGeometries.set(key, g);
  return g;
}

/** Triangles of a species at a detail level (tests and the performance report). */
export function rigTriangles(species: SpeciesId, detail: Detail): number {
  const g = rigGeometry(species, detail, species === 'zombie' ? 'zombie-green' : 'royal');
  const parts: (BufferGeometry | null)[] = [g.body, g.head, g.eyes, g.iris?.geometry ?? null, g.glints, ...g.lids.map((l) => l.geometry), ...g.brows.map((b) => b.geometry), ...g.arms, ...g.legs];
  if (species === 'alien') parts.push(...hornModel('curved', detail).geometry);
  return Math.round(parts.reduce((n, p) => n + (p ? p.attributes.position.count / 3 : 0), 0));
}

const damp = (a: number, b: number, rate: number, dt: number) => a + (b - a) * (1 - Math.exp(-rate * dt));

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

/** Damped spring step (semi-implicit Euler): returns nothing, updates s.x / s.v toward 0. */
interface Spring {
  x: number;
  v: number;
}
function spring(s: Spring, k: number, c: number, dt: number): void {
  s.v += (-k * s.x - c * s.v) * dt;
  s.x += s.v * dt;
}

// --- Axe swing (Phase 3.0) ------------------------------------------------------

/** Landing squash length (s). */
const LAND_TIME = 0.22;
/** Swing length (s). */
export const SWING_DURATION = SWING_DURATION_MS / 1000;
/** Axe angle in the hand at rest (rad about the arm's X axis): handle up and a little forward, blade facing forward. */
const AXE_REST = 0.5;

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

/**
 * What the right hand holds: the axe, the Flame Blaster, a snowball, the alien's energy orb (Energy
 * Pulse, Phase 3.16), Survival's Plasma or Arc Blaster (Phase 3.21.8) or nothing (the Zombie Swipe is the arm itself).
 */
export type HeldItem = 'blaster' | 'snowball' | 'orb' | BlasterKind | 'none';

/** The hand item that goes with a primary ability (no equipment). */
const PRIMARY_ITEM: Record<PrimaryId, HeldItem> = { axe: 'none', 'energy-pulse': 'orb', 'zombie-swipe': 'none', 'plasma-blaster': 'plasma', 'arc-blaster': 'arc' };

// Plasma and Arc Blaster (Phase 3.21.8): the arm comes up to aim (the Flame Blaster's pose), kicks back as the shot leaves and settles; the
// weapon stays up for the whole animation, so shooting on the move reads clearly. Values: the arm's kick (rad), the weapon's tip (rad).
const SHOT_AIM = 26;
// The camera looks from right behind: the weapon is held a little out to the side, so the round body does not hide it.
const SHOT_SPLAY = -0.62;
const SHOT_KICK: Record<BlasterKind, { arm: number; tip: number; lean: number }> = { plasma: { arm: 0.34, tip: -0.22, lean: -0.1 }, arc: { arm: 0.2, tip: -0.12, lean: -0.05 } };

// Energy Pulse (alien, Phase 3.16): both hands draw back to the chest while the orb swells, then
// thrust forward (the pulse leaves at PRIMARIES['energy-pulse'].impactMs), hold, and come back.
const PULSE_IMPACT_U = PRIMARIES['energy-pulse'].impactMs / PRIMARIES['energy-pulse'].durationMs;
const K_PULSE_ARM = [0, 0, 0.3, 0.42, PULSE_IMPACT_U - 0.04, -1.62, 0.7, -1.5, 1, -1.1];
const K_PULSE_SPLAY = [0, 0, 0.3, 0.5, PULSE_IMPACT_U - 0.04, 0.2, 1, 0.2];
const K_PULSE_LEAN = [0, 0, 0.3, -0.14, PULSE_IMPACT_U, 0.2, 0.7, 0.12, 1, 0];
const K_PULSE_ORB = [0, 1, 0.3, 1.7, PULSE_IMPACT_U - 0.02, 1.9, PULSE_IMPACT_U + 0.04, 0, 0.8, 0, 1, 1];
const K_PULSE_STRETCH = [PULSE_IMPACT_U - 0.06, 0, PULSE_IMPACT_U + 0.02, 1, 0.75, 0];
// Zombie Swipe: the right arm goes out to the side, swells to a cartoonishly big size, winds back
// and sweeps across the front (rotation.y > 0 is forward), with a body twist and a lean into it.
const K_SWIPE_SWEEP = [0, 0, 0.28, -0.75, 0.38, -0.55, 0.55, 1.75, 0.72, 2.05, 1, 1.2];
const K_SWIPE_SIDE = [0, -0.4, 0.22, -1.5, 0.6, -1.35, 1, -0.5];
const K_SWIPE_SCALE = [0, 1, 0.28, 1.55, 0.5, 1.75, 0.72, 1.6, 1, 1];
const K_SWIPE_TWIST = [0, 0, 0.3, -0.38, 0.56, 0.42, 0.8, 0.2, 1, 0];
const K_SWIPE_LEAN = [0, 0, 0.3, -0.06, 0.5, 0.22, 0.75, 0.12, 1, 0];
const K_SWIPE_HOP = [0, 0, 0.32, 0.04, 0.5, -0.02, 0.7, 0, 1, 0];
// Zombie Stomp: a crouch, a bounce into the air with the arms flung up, a heavy landing at
// STOMP.impactMs (the ring starts there) and a big squash that recovers with a wobble.
const STOMP_LAND = STOMP.impactMs / 1000;
const STOMP_TIME = STOMP_LAND + 0.45;
// Species change pop (made for Phase 3.17's Infection; kept for reuse): the character squashes small and pops back in its new species.
const CONVERT_TIME = 0.45;
const K_CONVERT = [0, 1, 0.25, 0.62, 0.5, 1.22, 0.75, 0.96, 1, 1];
// Teleport: the character pops back in at the destination (scale and a spin).
const APPEAR_TIME = 0.42;
const K_APPEAR = [0, 0.05, 0.45, 1.18, 0.7, 0.94, 1, 1];
/** Overhand throw length (s). The snowball leaves the hand at RELEASE_U. */
export const THROW_DURATION = 0.42;
const RELEASE_U = SNOWBALLS.releaseMs / 1000 / THROW_DURATION;
const K_THROW_ARM = [0, -0.9, 0.17, -3.0, RELEASE_U, -1.55, 0.42, -0.45, 0.6, -0.65];
const K_THROW_SPLAY = [0, -0.42, 0.17, -0.62, RELEASE_U, -0.3, 0.6, -0.36];
const K_THROW_TWIST = [0, 0, 0.17, 0.38, 0.34, -0.26, 0.62, -0.1, 1, 0];
const K_THROW_LEAN = [0, 0, 0.17, -0.12, 0.34, 0.17, 0.62, 0.06, 1, 0];

// --- Species personalities (Phase 3.12) ------------------------------------------------

/**
 * How each species moves. The same state drives both (identical gameplay, collisions and timing:
 * strides, footsteps, jumps); only the poses on top differ.
 */
interface Personality {
  /** Walk bob height (m), leg and arm swing (rad), arms' rest splay, forward lean, side waddle. */
  bob: number;
  legAmp: number;
  armAmp: number;
  armRest: number;
  lean: number;
  waddle: number;
  /** Jump stretch and landing squash strength. */
  stretch: number;
  squash: number;
}

const PERSONALITY: Record<SpeciesId, Personality> = {
  // Bouncy, springy, energetic: big squash and stretch, arms flung up when jumping.
  alien: { bob: 0.062, legAmp: 0.8, armAmp: 0.95, armRest: 0.36, lean: 0.13, waddle: 0.06, stretch: 0.17, squash: 0.2 },
  // Wobbly and a bit clumsy: stiff little steps, a big side-to-side roll, a head with a mind of its own.
  zombie: { bob: 0.03, legAmp: 0.56, armAmp: 0.55, armRest: 0.16, lean: 0.08, waddle: 0.13, stretch: 0.09, squash: 0.13 },
};

/**
 * A gait on top of the species' personality (Phase 3.19.7: Survival's Runner and Tank zombies; players have none). `stride` scales
 * the stride length (match it to the body's size so feet don't slide), the others scale the leg and arm swing and the bob, add
 * forward lean (rad) and scale the side-to-side roll.
 */
export interface Gait {
  stride: number;
  leg: number;
  arm: number;
  bob: number;
  lean: number;
  waddle: number;
}

/** Margin above an accessory's resting top (body-local m) for bobbing, hops and the jump stretch. */
const TOP_STRETCH = 1.09;
const TOP_BOB = 0.07;

/** Eyelid angles (rad about X; rest is per eye): fully closed, wide open. */
const LID_CLOSED = 0.78;
const LID_WIDE = -0.9;
/** How long the eyes stay shut in a blink (s). */
const BLINK_TIME = 0.14;

interface LidState {
  mesh: Mesh;
  /** Rest angle (open), and whether this is a lower lid. */
  rest: number;
  lower: boolean;
  /** Blink delay after the first eye (s): the zombie's eyes are never quite in sync. */
  lag: number;
}

/**
 * A playable character (Phase 3.12): an alien or a zombie, wearing its cosmetics, with the full
 * animation set (walk, sprint, jump, the axe swing, the snowball throw, the Flame Blaster) and a
 * personality per species. Changing species or colour swaps the shared geometry in place: the
 * same object, pivots and held items stay (no duplicate characters).
 */
export class PlayerCharacter implements CharacterView {
  readonly object = new Group();
  walkSpeedRef = 4.2;
  /** Sprinting speed (m/s): the sprint pose (longer strides, lean) is full strength here. */
  sprintSpeedRef = 6.5;
  /** A different way of moving (Survival's zombie types, Phase 3.19.7), or null: the species' own. */
  gait: Gait | null = null;

  private readonly scaled = new Group();
  private readonly bodyPivot = new Group();
  private readonly headPivot = new Group();
  private readonly armL = new Group();
  private readonly armR = new Group();
  private readonly legL = new Group();
  private readonly legR = new Group();
  private readonly hornPivots = [new Group(), new Group()];
  /** Holds the axe in the right hand; rotates for the swing's wrist snap. */
  private readonly axePivot = new Group();
  /** Holds the Flame Blaster in the same hand (built on first use). */
  private readonly blasterPivot = new Group();
  private nozzle: Object3D | null = null;
  /** Holds a snowball in the same hand (Phase 3.10, built on first use). */
  private readonly snowballPivot = new Group();
  private snowballMesh: Mesh | null = null;
  /** The alien's energy orb (Phase 3.16), built when first needed. */
  private readonly orbPivot = new Group();
  /** Survival's Plasma and Arc Blasters (Phase 3.21.8), each made when first held. */
  private readonly weapons: Record<BlasterKind, { pivot: Group; muzzle: Object3D | null }> = { plasma: { pivot: new Group(), muzzle: null }, arc: { pivot: new Group(), muzzle: null } };
  private orb: Group | null = null;
  /** Team marker ring on the ground (Phase 3.16), built when a team is first set. */
  private teamMarker: Mesh | null = null;
  private held: HeldItem = 'none';
  private prevHeld: HeldItem = 'none';
  private swap = 1;
  private aim = 0;
  private down = false;
  private readonly shadowBlob: Mesh;

  /** The species' meshes now shown (replaced when the species, colour, horns or detail change). */
  private rigMeshes: Mesh[] = [];
  private casters: Mesh[] = [];
  private lids: LidState[] = [];
  private brows: Mesh[] = [];
  private browRest: { y: number; rz: number }[] = [];
  private iris: Mesh | null = null;
  private hornMeshes: Mesh[] = [];
  private hornParams = { stiffness: 140, damping: 9, gain: 1 };
  private builtKey = '';
  private builtDetail = -1;
  private builtHorns = '';

  /** Appearance: what is worn now, and the meshes of each accessory slot. */
  private look: Look = { ...DEFAULT_LOOK };
  private readonly worn = new Map<AccessorySlot, Mesh[]>();
  /** Worn meshes the look itself hides (hair under a hat, a jacket under a costume). */
  private readonly covered = new Set<Mesh>();
  /** The rig's body, head and upper-arm meshes, which far detail merges with what is worn on them. */
  private main: { body: Mesh | null; head: Mesh | null; armL: Mesh | null; armR: Mesh | null } = { body: null, head: null, armL: null, armR: null };
  /**
   * Far detail (crowds far from the camera, Phase 3.20.1): each body part drawn merged with what is worn on it, one draw call
   * instead of several, with the same vertex colours: the character looks the same at every distance. `far` lists the merged
   * meshes and the meshes each one stands in for; `farKey` says what they were built from.
   */
  private farOn = false;
  private far: { mesh: Mesh; hides: Mesh[] }[] = [];
  private farKey = '';
  private shadows = true;
  /** Highest point of the worn accessories above the feet (m), with room for the animations; 0 = none. */
  accessoryTop = 0;
  /**
   * Whether the held item (axe, Flame Blaster, snowball) is drawn. The customization preview hides
   * it, so that the character design is shown on its own (Phase 3.12.1).
   */
  showHeldItem = true;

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
  /** Seconds since the latest blink started. */
  private blinkAge = 1e3;
  /** Seconds since a species-change pop started (CONVERT_TIME and more: none running). */
  private convertAge = 1e3;
  /** A celebration gesture being played (Phase 3.18): its id, seconds since it started, whether it repeats. */
  private gesture: GestureId | null = null;
  private gestureT = 0;
  private gestureLoop = false;
  private readonly gesturePose = newGesturePose();

  // Personality state (Phase 3.12): springs and idle antics.
  private readonly hornZ: Spring[] = [{ x: 0, v: 0 }, { x: 0, v: 0 }];
  private readonly hornX: Spring[] = [{ x: 0, v: 0 }, { x: 0, v: 0 }];
  private readonly headRoll: Spring = { x: 0, v: 0 };
  private readonly headPitch: Spring = { x: 0, v: 0 };
  private readonly headDrop: Spring = { x: 0, v: 0 };
  private lastBodyY = NaN;
  private lastBodyVy = 0;
  private lastSpeed = 0;
  private lastYaw = NaN;
  private gazeX = 0;
  private gazeY = 0;
  private gazeTargetX = 0;
  private gazeTargetY = 0;
  private nextGaze = 1;
  private nextAntic = 5;
  private antic = 0;
  private anticKind = 0;
  private anticT = 0;
  private flop = 0;

  constructor() {
    this.object.name = 'Character';
    this.scaled.scale.setScalar(CHARACTER_SCALE);
    this.object.add(this.scaled);
    this.scaled.add(this.bodyPivot, this.legL, this.legR);
    this.bodyPivot.add(this.headPivot, this.armL, this.armR);
    this.headPivot.add(...this.hornPivots);

    // The right hand's anchor (Phase 3.16.5: the woodcutter axe is no longer built or shown; the pivot
    // stays as the hand position the Flame Blaster and the snowball are placed from).
    this.axePivot.rotation.set(AXE_REST, 0, 0.5);
    this.armR.add(this.axePivot);
    // Flame Blaster (Phase 3.6) in the same hand, hidden until the power-up is picked up.
    this.blasterPivot.rotation.set(BLASTER_REST, 0, 0.42);
    this.blasterPivot.visible = false;
    this.armR.add(this.blasterPivot);
    // Snowball (Phase 3.10) cupped in the same hand, a little in front of it.
    this.snowballPivot.visible = false;
    this.armR.add(this.snowballPivot);
    // Energy orb (Phase 3.16): floats just in front of the hand.
    this.orbPivot.visible = false;
    this.armR.add(this.orbPivot);
    for (const w of Object.values(this.weapons)) {
      w.pivot.visible = false;
      this.armR.add(w.pivot);
    }

    // Soft contact shadow, always on (cheap; grounds the character on all presets).
    const r = resources();
    this.shadowBlob = new Mesh(r.shadowPlane, r.matShadow);
    this.shadowBlob.rotation.x = -Math.PI / 2;
    this.shadowBlob.position.y = 0.012;
    this.shadowBlob.scale.setScalar(0.95);
    this.shadowBlob.renderOrder = 1;
    this.object.add(this.shadowBlob);

    this.rebuildRig();
    this.applyAccessories(this.look, true);
  }

  /** The species shown. */
  get species(): SpeciesId {
    return this.look.species;
  }

  /** Top of the character with its accessories (m above the feet), for framing and labels. */
  get visualTop(): number {
    return Math.max(FRAMES[this.look.species].top, this.accessoryTop);
  }

  // --- Building ------------------------------------------------------------------------

  private mesh(geometry: BufferGeometry, material: Material, parent: Object3D, cast: boolean): Mesh {
    const m = new Mesh(geometry, material);
    m.castShadow = cast && this.shadows;
    m.receiveShadow = false;
    parent.add(m);
    this.rigMeshes.push(m);
    if (cast) this.casters.push(m);
    return m;
  }

  /** (Re)builds the species' meshes for its colour and the current detail level. */
  private rebuildRig(): void {
    const species = this.look.species;
    const key = `${species}:${this.look.body}:${detailLevel}`;
    this.builtDetail = detailVersion;
    if (key === this.builtKey) return;
    this.builtKey = key;
    for (const m of this.rigMeshes) m.removeFromParent();
    this.rigMeshes = [];
    this.casters = [];
    this.lids = [];
    this.brows = [];
    this.browRest = [];
    this.iris = null;
    const r = resources();
    const g = rigGeometry(species, detailLevel, this.look.body);
    const f = FRAMES[species];

    this.bodyPivot.position.set(0, f.baseY, 0);
    this.headPivot.position.set(0, f.headY, 0);
    this.armL.position.set(f.shoulderX, f.shoulderY, 0);
    this.armR.position.set(-f.shoulderX, f.shoulderY, 0);
    this.legL.position.set(f.hipX, f.hipY, 0);
    this.legR.position.set(-f.hipX, f.hipY, 0);
    this.axePivot.position.set(0, f.handY, 0.004);
    this.blasterPivot.position.copy(this.axePivot.position);
    this.snowballPivot.position.set(0, f.handY - 0.045, 0.03);
    this.orbPivot.position.set(0, f.handY - 0.07, 0.05);
    for (const w of Object.values(this.weapons)) w.pivot.position.copy(this.axePivot.position);

    this.main = { body: this.mesh(g.body, r.skin, this.bodyPivot, true), head: null, armL: null, armR: null };
    if (g.head) this.main.head = this.mesh(g.head, r.skin, this.headPivot, true);
    this.mesh(g.eyes, r.gloss, this.headPivot, false);
    this.mesh(g.glints, r.glint, this.headPivot, false);
    if (g.iris) {
      this.iris = this.mesh(g.iris.geometry, r.gloss, this.headPivot, false);
      this.iris.position.set(...g.iris.pivot);
    }
    g.lids.forEach((l, i) => {
      const m = this.mesh(l.geometry, r.skin, this.headPivot, false);
      m.position.set(...l.pivot);
      // Alien: upper lid (a little heavy: a mischievous look) and lower lid. Zombie: two droopy
      // upper lids, the big eye's sleepier, blinking a moment apart.
      const lower = species === 'alien' && i === 1;
      const rest = species === 'alien' ? (lower ? 0.86 : -0.84) : i === 0 ? -0.62 : -0.24;
      this.lids.push({ mesh: m, rest, lower, lag: species === 'zombie' && i === 1 ? 0.07 : 0 });
    });
    for (const b of g.brows) {
      const m = this.mesh(b.geometry, r.skin, this.headPivot, false);
      m.position.set(...b.pivot);
      this.brows.push(m);
      this.browRest.push({ y: b.pivot[1], rz: 0 });
    }
    this.main.armL = this.mesh(g.arms[0], r.skin, this.armL, true);
    this.main.armR = this.mesh(g.arms[1], r.skin, this.armR, true);
    this.mesh(g.legs[0], r.skin, this.legL, true);
    this.mesh(g.legs[1], r.skin, this.legR, true);
    this.builtHorns = '';
    this.rebuildHorns();
  }

  /** Alien horns for the chosen style (springy pivots at their roots). */
  private rebuildHorns(): void {
    const key = this.look.species === 'alien' ? `${this.look.horns}:${detailLevel}` : '';
    if (key === this.builtHorns) return;
    this.builtHorns = key;
    for (const m of this.hornMeshes) {
      m.removeFromParent();
      this.casters = this.casters.filter((c) => c !== m);
      this.rigMeshes = this.rigMeshes.filter((c) => c !== m);
    }
    this.hornMeshes = [];
    if (!key) return;
    const h = hornModel(this.look.horns, detailLevel);
    this.hornParams = h;
    const r = resources();
    this.hornPivots.forEach((p, i) => {
      const s = i === 0 ? 1 : -1;
      p.position.set(s * HORN_ROOT.x, HORN_ROOT.y, HORN_ROOT.z);
      this.hornMeshes.push(this.mesh(h.geometry[i], r.skin, p, true));
    });
    this.updateHornVisibility();
  }

  private updateHornVisibility(): void {
    const hidden = !!accessoryModel('hat', this.look.hat, this.look.species)?.def.hidesHorns;
    for (const p of this.hornPivots) p.visible = !hidden;
  }

  /**
   * Shows an appearance. A new species or colour swaps the shared character geometry; for the
   * accessories only slots that changed are touched (geometry and materials are shared, built once
   * per item and species); nothing else is rebuilt.
   */
  setAppearance(next: Look, crowd = false): void {
    // `crowd`: a look made by the page itself for a computer-controlled zombie (Phase 3.19.7: its type's jacket, which is not a
    // player item). It is shown as given; anything from a player or the network is checked against the registry first.
    const look = crowd ? { ...next } : normalizeLook(next);
    const speciesChanged = look.species !== this.look.species;
    const prev = this.look;
    this.look = { ...look };
    if (speciesChanged || look.body !== prev.body) this.rebuildRig();
    if (look.horns !== prev.horns || speciesChanged) this.rebuildHorns();
    this.applyAccessories(speciesChanged ? null : prev, speciesChanged);
    this.applyDetail();
  }

  /** Swaps the accessory meshes of slots that differ from `prev` (all of them when `all`). */
  private applyAccessories(prev: Look | null, all: boolean): void {
    const look = this.look;
    const mats = accessoryMaterials();
    let changed = all;
    for (const slot of ACCESSORY_SLOTS) {
      if (!all && prev && look[slot] === prev[slot]) continue;
      changed = true;
      for (const m of this.worn.get(slot) ?? []) m.removeFromParent();
      this.worn.delete(slot);
      const item = accessoryModel(slot, look[slot] as never, look.species);
      if (!item) continue;
      const meshes: Mesh[] = [];
      const anchor = SLOT_ANCHOR[slot] === 'head' ? this.headPivot : this.bodyPivot;
      const add = (parent: Object3D, geo: BufferGeometry | undefined, mat: Material) => {
        if (!geo) return;
        const m = new Mesh(geo, mat);
        m.castShadow = this.shadows && mat !== mats.glass;
        m.receiveShadow = false;
        m.name = `${slot}:${look[slot]}`;
        if (mat === mats.glass) m.renderOrder = 2;
        parent.add(m);
        meshes.push(m);
      };
      add(anchor, item.model.cloth, mats.cloth);
      add(anchor, item.model.shiny, mats.shiny);
      add(anchor, item.model.glass, mats.glass);
      add(this.armL, item.model.sleeve, mats.cloth);
      add(this.armR, item.model.sleeve, mats.cloth);
      this.worn.set(slot, meshes);
    }
    if (!changed) return;
    // Hats cover the zombie's hair; antlers replace the alien's horns; costumes replace the jacket.
    const hat = accessoryModel('hat', look.hat, look.species)?.def;
    const clothing = accessoryModel('clothing', look.clothing, look.species)?.def;
    this.covered.clear();
    if (hat?.coversHair) for (const m of this.worn.get('hair') ?? []) this.covered.add(m);
    if (clothing?.hidesJacket) for (const m of this.worn.get('jacket') ?? []) this.covered.add(m);
    for (const meshes of this.worn.values()) for (const m of meshes) m.visible = !this.covered.has(m);
    this.updateHornVisibility();
    const f = FRAMES[look.species];
    let top = -Infinity;
    for (const [slot, meshes] of this.worn) {
      for (const m of meshes) {
        if (this.covered.has(m) || m.parent === this.armL || m.parent === this.armR) continue;
        m.geometry.boundingBox ?? m.geometry.computeBoundingBox();
        top = Math.max(top, m.geometry.boundingBox!.max.y + (SLOT_ANCHOR[slot] === 'head' ? f.headY : 0));
      }
    }
    this.accessoryTop = top > -Infinity ? (f.baseY + TOP_BOB + top * TOP_STRETCH) * CHARACTER_SCALE : 0;
  }

  /** Switches the body (or skin) colour. Swaps shared resources only. */
  setBody(id: Look['body']): void {
    if (!findItem('body', id)) return;
    this.setAppearance({ ...this.look, body: id });
  }

  /**
   * Far detail for a crowd far from the camera (Phase 3.20.1; replaces Phase 3.18.3A's hiding of hair and clothes, which made a
   * zombie seem to change clothes as it walked away: its jacket vanished and the T-shirt painted on the torso showed). The body,
   * head and upper arms are each drawn merged with what is worn on them: the same shapes and the same vertex colours in fewer
   * draw calls (the default zombie: 5 fewer, as before). Only the surface finish differs (all matte), invisible at that range.
   * See-through parts (lenses) stay as they are. Switching back restores the near meshes exactly.
   */
  setFarDetail(far: boolean): void {
    if (far === this.farOn) return;
    this.farOn = far;
    this.applyDetail();
  }

  /** Far or near detail as asked; rebuilds the merged meshes when the rig or what is worn changed. */
  private applyDetail(): void {
    if (!this.farOn && this.far.length === 0) return;
    // Near: the rig and what is worn, as built (the look's own covering kept).
    for (const f of this.far) f.mesh.visible = false;
    for (const m of [this.main.body, this.main.head, this.main.armL, this.main.armR]) if (m) m.visible = true;
    for (const meshes of this.worn.values()) for (const m of meshes) m.visible = !this.covered.has(m);
    if (!this.farOn) return;
    const glass = accessoryMaterials().glass;
    const parts: [Object3D, Mesh | null][] = [[this.bodyPivot, this.main.body], [this.headPivot, this.main.head], [this.armL, this.main.armL], [this.armR, this.main.armR]];
    const plan = parts.map(([pivot, main]) => {
      const extras: Mesh[] = [];
      if (main) for (const meshes of this.worn.values()) for (const m of meshes) if (m.parent === pivot && m.material !== glass && !this.covered.has(m)) extras.push(m);
      return { pivot, main, extras };
    });
    const key = `${this.builtKey}|${plan.map((p, i) => `${i}:${p.extras.map((m) => `${m.name}/${(m.material as Material).uuid}`).join(',')}`).join('|')}`;
    if (key !== this.farKey) {
      for (const f of this.far) f.mesh.removeFromParent();
      this.far = [];
      this.farKey = key;
      const skin = resources().skin;
      plan.forEach(({ pivot, main, extras }, i) => {
        if (!main || !extras.length) return;
        const geo = farGeometry(`${this.builtKey}|${i}|${extras.map((m) => `${m.name}/${(m.material as Material).uuid}`).join(',')}`, [main.geometry, ...extras.map((m) => m.geometry)]);
        if (!geo) return;
        const mesh = new Mesh(geo, skin);
        mesh.name = 'far-detail';
        mesh.castShadow = this.shadows;
        mesh.receiveShadow = false;
        pivot.add(mesh);
        this.far.push({ mesh, hides: [main, ...extras] });
      });
    }
    for (const f of this.far) {
      f.mesh.visible = true;
      for (const m of f.hides) m.visible = false;
    }
  }

  /** Far detail on, and the draw calls the character's body, head, arms and what is worn take now (tests). */
  describeDetail(): { far: boolean; meshes: number; merged: number } {
    let meshes = 0;
    for (const m of [this.main.body, this.main.head, this.main.armL, this.main.armR]) if (m?.visible) meshes++;
    for (const list of this.worn.values()) for (const m of list) if (m.visible) meshes++;
    for (const f of this.far) if (f.mesh.visible) meshes++;
    return { far: this.farOn, meshes, merged: this.far.filter((f) => f.mesh.visible).length };
  }

  /** The appearance shown now (a copy). */
  get appearance(): Look {
    return { ...this.look };
  }

  setShadowCasting(enabled: boolean): void {
    this.shadows = enabled;
    for (const m of this.casters) m.castShadow = enabled;
    const glass = accessoryMaterials().glass;
    for (const meshes of this.worn.values()) for (const m of meshes) m.castShadow = enabled && m.material !== glass;
    for (const f of this.far) f.mesh.castShadow = enabled;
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

  /** Where a shot of the Plasma or Arc Blaster in hand comes out, in world space (Phase 3.21.8); false when neither is in hand. */
  muzzleOrigin(pos: Vector3): boolean {
    const w = this.held === 'plasma' || this.held === 'arc' ? this.weapons[this.held] : null;
    if (!w?.muzzle || !w.pivot.visible || this.down) return false;
    w.muzzle.updateWorldMatrix(true, false);
    pos.setFromMatrixPosition(w.muzzle.matrixWorld);
    return true;
  }

  /** Team identification (Phase 3.16): a ring in the team's colour on the ground; null hides it. */
  setTeam(team: TeamId | null): void {
    if (!team && !this.teamMarker) return;
    if (!this.teamMarker) {
      this.teamMarker = createTeamMarker();
      this.object.add(this.teamMarker);
    }
    setTeamMarker(this.teamMarker, team);
  }

  /** Plays the short squash-and-pop of a species change (the species is swapped by setAppearance; made for Infection, no current mode calls it). */
  convertPop(): void {
    this.convertAge = 0;
  }

  /**
   * Plays a gesture (see gestures.ts) over the normal animation: it blends in and, unless it loops,
   * out again. A gesture of the other species is ignored. Playing one replaces the one before.
   */
  playGesture(id: GestureId, loop = false): void {
    if (GESTURES[id].species !== this.look.species) return;
    this.gesture = id;
    this.gestureT = 0;
    this.gestureLoop = loop;
  }

  stopGesture(): void {
    this.gesture = null;
  }

  /** The gesture playing now (tests). */
  get gestureId(): GestureId | null {
    return this.gesture;
  }

  /** The team shown by the marker (tests). */
  get teamShown(): boolean {
    return !!this.teamMarker?.visible;
  }

  /** Which accessory is in hand (tests and debugging). */
  get accessory(): HeldItem | 'swapping' {
    return this.swap < 1 ? 'swapping' : this.held;
  }

  /** Rig details (tests): meshes, triangles and the detail level built. */
  describeRig(): { species: SpeciesId; detail: Detail; meshes: number; triangles: number; horns: string } {
    let tris = 0;
    for (const m of this.rigMeshes) tris += m.geometry.attributes.position.count / 3;
    return { species: this.look.species, detail: detailLevel, meshes: this.rigMeshes.length, triangles: Math.round(tris), horns: this.builtHorns };
  }

  /**
   * Swaps what the hand holds (shrink the old item, then pop the new one in with a little overshoot):
   * the Flame Blaster while it lasts, else a snowball while any are carried (and until a throw that
   * used the last one has finished), else the primary ability's item (the axe; the alien's orb; the
   * zombie's empty hand).
   */
  private updateItems(state: PlayerState, dt: number): void {
    const throwing = this.held === 'snowball' && state.throwTime < THROW_DURATION;
    const target: HeldItem = state.blaster > 0 ? 'blaster' : state.snowballs > 0 || throwing ? 'snowball' : PRIMARY_ITEM[state.primary];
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
    if ((this.held === 'orb' || this.prevHeld === 'orb') && !this.orb) {
      this.orb = createEnergyOrb();
      this.orbPivot.add(this.orb);
    }
    for (const kind of ['plasma', 'arc'] as const) {
      const w = this.weapons[kind];
      if (w.muzzle || (this.held !== kind && this.prevHeld !== kind)) continue;
      const b = createBlaster(kind);
      w.pivot.add(b.object);
      w.muzzle = b.muzzle;
    }
    const pop = smooth(0.5, 1, this.swap);
    const popIn = pop + 0.25 * Math.sin(pop * Math.PI); // swells a little past full size, then settles
    const shrink = 1 - smooth(0, 0.5, this.swap);
    const scaleOf = (item: HeldItem) => (item === this.held ? popIn : item === this.prevHeld ? shrink : 0);
    for (const [item, pivot] of [['blaster', this.blasterPivot], ['snowball', this.snowballPivot], ['orb', this.orbPivot], ['plasma', this.weapons.plasma.pivot], ['arc', this.weapons.arc.pivot]] as const) {
      const k = scaleOf(item);
      pivot.visible = k > 0.001 && this.showHeldItem;
      pivot.scale.setScalar(Math.max(0.001, k));
    }
  }

  update(state: PlayerState, dt: number): void {
    if (this.builtDetail !== detailVersion) {
      this.rebuildRig();
      this.rebuildHorns();
      this.applyDetail(); // far detail follows the new rig (the same look in the new detail level's shapes)
    }
    const species = this.look.species;
    const P = PERSONALITY[species];
    const f = FRAMES[species];
    const alien = species === 'alien';

    // Knockout game: hidden while knocked out; blinks during spawn protection.
    this.object.visible = !state.down && !(state.protectTime > 0 && Math.floor(state.protectTime * 8) % 2 === 1);
    this.object.position.set(state.position.x, state.position.y, state.position.z);
    this.object.rotation.y = state.yaw;

    const speed = Math.hypot(state.velocity.x, state.velocity.z);
    // Jump state (Phase 3.2), tracked by the view itself so remote players animate the same way.
    const airborne = state.airborne;
    let landed = false;
    if (airborne && !this.wasAirborne) {
      // Takeoff. The local player already crouched (state.crouch); remote players get a quick
      // squash here instead, since the crouch happens before their first airborne message.
      this.takeoffKick = this.lastCrouch > 0 ? 0 : 1;
      this.takeoffT = 0;
      if (state.vy > 1) this.jumps++; // a jump, not stepping off a ledge
      this.headPitch.v -= 1.5;
    }
    if (!airborne && this.wasAirborne) {
      this.landT = 0;
      this.landAmp = Math.min(1, Math.max(0.35, -this.lastVy / 6)); // harder landings squash more
      this.landSpeed = Math.max(0, -this.lastVy);
      this.landings++;
      landed = true;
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
    const gt = this.gait;
    if (!airborne) this.phase = (this.phase + (speed * dt * Math.PI * 2) / ((1.1 + 0.35 * sp) * (gt ? gt.stride : 1))) % (Math.PI * 200);
    // A foot is planted at the low point of the bob (phase = π/2 + kπ): one footstep per crossing.
    const stepIndex = Math.floor(this.phase / Math.PI - 0.5);
    if (stepIndex !== this.stepIndex) {
      this.stepIndex = stepIndex;
      if (!airborne && !state.down && speed > 0.6 && this.walk > 0.3) {
        this.steps++;
        // Zombie: every step jolts the head to one side (a wobbly walk).
        this.headRoll.v += (stepIndex % 2 === 0 ? 1 : -1) * (1.3 + 0.8 * sp);
      }
    }
    this.time += dt;
    this.down = state.down;
    this.updateItems(state, dt);
    // With the Flame Blaster in hand the click puffs a flame (aiming pose) instead of a chop.
    const holding = this.held === 'blaster' && this.swap >= 0.5;
    const puffing = holding && state.swingTime < FLAME_EMIT;
    // Survival's Plasma and Arc Blasters (Phase 3.21.8) aim the same way while they shoot.
    const gun = this.held === 'plasma' || this.held === 'arc' ? this.held : null;
    const shotMs = state.swingTime * 1000;
    const shooting = gun !== null && shotMs < PRIMARIES[state.primary].durationMs;
    this.aim = damp(this.aim, puffing || shooting ? 1 : 0, shooting ? SHOT_AIM : puffing ? 18 : 7, dt);
    // The swing is the primary ability's animation (Phase 3.16): the axe chop, the Energy Pulse with
    // the orb in hand, or the Zombie Swipe with an empty hand (not while a snowball is in hand).
    const motion = this.held === 'orb' ? 'pulse' : this.held === 'none' ? 'swipe' : 'chop';
    const swingU = state.swingTime / (motion === 'chop' ? SWING_DURATION : PRIMARIES[state.primary].durationMs / 1000);
    const swinging = swingU < 1 && !holding && !gun;
    // Snowball throw (Phase 3.10): only with a snowball in hand.
    const throwU = state.throwTime / THROW_DURATION;
    const throwingNow = throwU < 1 && this.held === 'snowball';
    this.idleTime = speed < 0.05 && !swinging && !shooting && !throwingNow && !airborne ? this.idleTime + dt : 0;

    const w = this.walk;
    const s = Math.sin(this.phase);
    const idle = (1 - w) * (1 - this.air);
    const bob = Math.abs(Math.cos(this.phase)) * P.bob * w * (1 + 0.4 * sp) * (gt ? gt.bob : 1);
    const breathe = Math.sin(this.time * 2.4) * idle;

    const legAmp = P.legAmp * (1 + 0.25 * sp) * (gt ? gt.leg : 1);
    this.legL.rotation.set(s * legAmp * w, 0, 0);
    this.legR.rotation.set(-s * legAmp * w * (alien ? 1 : 0.8), 0, 0); // the zombie limps a little

    this.bodyPivot.position.y = f.baseY + bob;
    this.bodyPivot.rotation.x = P.lean * w + 0.12 * sp + (gt ? gt.lean * w : 0); // subtle extra forward lean when sprinting
    this.bodyPivot.rotation.z = s * P.waddle * w * (gt ? gt.waddle : 1);
    this.bodyPivot.rotation.y = 0;
    this.bodyPivot.scale.set(1 - breathe * 0.008, 1 + breathe * 0.018, 1 - breathe * 0.008);

    // Arms swing opposite to legs (wider when sprinting); gentle sway when idle.
    const armAmp = P.armAmp * (1 + 0.3 * sp);
    const sway = Math.sin(this.time * 1.6) * 0.06 * (1 - w);
    this.armL.rotation.set(-s * armAmp * w, 0, P.armRest + sway);
    this.armR.rotation.set(s * armAmp * w, 0, -P.armRest - sway);
    this.armR.scale.setScalar(1);
    this.scaled.position.set(0, 0, 0);
    this.scaled.rotation.y = 0;
    this.scaled.scale.setScalar(CHARACTER_SCALE);

    if (alien) this.alienPose(w, sp, idle);
    else this.zombiePose(w, sp, idle, dt);
    if (gt) { // the type's arm swing (a Runner pumps and reaches, a Tank's arms hang heavy)
      this.armL.rotation.x *= 1 + (gt.arm - 1) * w;
      this.armR.rotation.x *= 1 + (gt.arm - 1) * w;
    }

    this.axePivot.rotation.x = AXE_REST;
    this.blasterPivot.rotation.set(BLASTER_REST, 0, 0.42);
    if (gun) this.weapons[gun].pivot.rotation.set(BLASTER_REST, 0, 0.42);

    // In the air: arms lift outward, one foot forward and one back, a small paddle; the body
    // stretches while rising and relaxes on the way down. Aliens fling their arms right up; zombies
    // flail theirs.
    const air = this.air;
    const rise = Math.max(-0.4, Math.min(1, state.vy / 6)) * air;
    if (air > 0.001) {
      const paddle = Math.sin(this.time * 9) * 0.12;
      if (alien) {
        const up = 1.3 + 0.35 * Math.max(0, rise);
        this.armL.rotation.z += (P.armRest + up + paddle - this.armL.rotation.z) * air;
        this.armR.rotation.z += (-P.armRest - up - paddle - this.armR.rotation.z) * air;
        this.armL.rotation.x += (-0.35 - this.armL.rotation.x) * air;
        this.armR.rotation.x += (-0.35 - this.armR.rotation.x) * air;
        this.legL.rotation.x += (-0.55 + paddle - this.legL.rotation.x) * air;
        this.legR.rotation.x += (0.3 - paddle - this.legR.rotation.x) * air;
        this.bodyPivot.rotation.x -= 0.18 * rise; // leans back rising, tips forward falling
      } else {
        const flail = Math.sin(this.time * 15);
        this.armL.rotation.z += (0.9 + flail * 0.35 - this.armL.rotation.z) * air;
        this.armR.rotation.z += (-0.8 + flail * 0.35 - this.armR.rotation.z) * air;
        this.armL.rotation.x += (-1.7 + flail * 0.3 - this.armL.rotation.x) * air;
        this.armR.rotation.x += (-1.2 - flail * 0.3 - this.armR.rotation.x) * air;
        const kick = Math.sin(this.time * 12) * 0.45;
        this.legL.rotation.x += (-0.3 + kick - this.legL.rotation.x) * air;
        this.legR.rotation.x += (0.15 - kick - this.legR.rotation.x) * air;
      }
      this.bodyPivot.scale.y += P.stretch * rise;
      this.bodyPivot.scale.x -= P.stretch * 0.5 * rise;
      this.bodyPivot.scale.z -= P.stretch * 0.5 * rise;
    }

    // Squash: crouch before takeoff, a quick kick at takeoff (remote), and on landing.
    const crouch = state.crouch > 0 ? 1 : 0;
    const kick = this.takeoffKick * Math.max(0, 1 - this.takeoffT / 0.08);
    const lt = this.landT / LAND_TIME;
    const land = lt < 1 ? this.landAmp * Math.sin(Math.min(1, lt * 4) * Math.PI * 0.5) * (1 - lt) * (1 - lt) : 0;
    const squash = Math.max(crouch, kick, land);
    if (squash > 0) {
      const q = P.squash / 0.13;
      this.bodyPivot.scale.y -= 0.13 * q * squash;
      this.bodyPivot.scale.x += 0.08 * q * squash;
      this.bodyPivot.scale.z += 0.08 * q * squash;
      this.bodyPivot.position.y -= 0.035 * q * squash;
      this.armL.rotation.z += 0.25 * squash;
      this.armR.rotation.z -= 0.25 * squash;
    }
    if (landed) {
      // Zombie: a comical landing (the head keeps going, bobbles, the arms flop out).
      this.headPitch.v += 4.5 * this.landAmp;
      this.headDrop.v -= 1.3 * this.landAmp;
      this.headRoll.v += (Math.random() < 0.5 ? -1 : 1) * 3 * this.landAmp;
      this.flop = this.landAmp;
      for (let i = 0; i < 2; i++) this.hornZ[i].v += 6 * this.landAmp * this.hornParams.gain;
    }

    // Axe swing: blends the right arm from its idle/walk pose into the chop and back, and adds
    // a lean, twist, hop and squash on top of the body animation. Legs keep walking.
    let squint = false;
    let wide = false;
    if (swinging && motion === 'pulse') {
      this.pulsePose(swingU);
      squint = swingU > PULSE_IMPACT_U - 0.05 && swingU < PULSE_IMPACT_U + 0.15;
    } else if (swinging && motion === 'swipe') {
      this.swipePose(swingU);
      wide = true;
    } else if (swinging) {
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
      squint = q > 0.4;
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
      if (u >= RELEASE_U && this.snowballPivot.visible && this.showHeldItem) {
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
      // The kick of a shot: a jolt as it leaves, gone a fifth of a second later.
      const sinceShot = gun ? shotMs - PRIMARIES[state.primary].impactMs : -1;
      const kick = sinceShot >= 0 && sinceShot < 200 ? (1 - sinceShot / 200) ** 2 : 0;
      const k = gun ? SHOT_KICK[gun] : null;
      const pivot = gun ? this.weapons[gun].pivot : this.blasterPivot;
      this.armR.rotation.x += (AIM_ARM + shake - (k ? k.arm * kick : 0) - this.armR.rotation.x) * a;
      const splay = gun ? SHOT_SPLAY : AIM_SPLAY;
      this.armR.rotation.z += (splay - this.armR.rotation.z) * a;
      pivot.rotation.x = BLASTER_REST + (AIM_PITCH - AIM_ARM - BLASTER_REST + (k ? (k.arm + k.tip) * kick : 0)) * a;
      pivot.rotation.y = AIM_YAW * a;
      pivot.rotation.z = 0.42 + (-splay - 0.42) * a;
      this.bodyPivot.rotation.x -= 0.06 * a - (k ? k.lean * kick : 0);
      this.bodyPivot.position.y += Math.abs(shake) * 0.12 * a;
    }

    // Face: blinking, squinting on impacts and landings, wide eyes in the air.
    this.nextBlink -= dt;
    if (this.nextBlink <= 0) {
      this.blinkAge = 0;
      // Now and then a quick double blink.
      this.nextBlink = Math.random() < 0.2 ? 0.3 : 2.2 + Math.random() * 3;
    }
    this.blinkAge += dt;
    // Special abilities (Phase 3.16): the Teleport's arrival and the Zombie Stomp.
    const t = state.specialTime;
    if (state.special === 'teleport' && t < APPEAR_TIME) {
      const u = t / APPEAR_TIME;
      this.scaled.scale.setScalar(CHARACTER_SCALE * curve(K_APPEAR, u));
      this.scaled.rotation.y = (1 - smooth(0, 1, u)) * Math.PI * 2;
      wide = true;
    } else if (state.special === 'zombie-stomp' && t < STOMP_TIME) {
      const landing = this.stompPose(t);
      wide = wide || t < STOMP_LAND;
      squint = squint || landing;
    }
    if (this.convertAge < CONVERT_TIME) {
      this.convertAge += dt;
      this.scaled.scale.multiplyScalar(curve(K_CONVERT, Math.min(1, this.convertAge / CONVERT_TIME)));
    }
    if (this.gesture) this.applyGesture(dt);
    if (this.orb && this.orbPivot.visible) {
      // The orb hovers and spins gently in the hand.
      this.orb.position.y = Math.sin(this.time * 5) * 0.012;
      this.orb.rotation.y = this.time * 3;
    }

    const squinting = (squint || land > 0.5) && !wide;
    this.animateFace(dt, squinting, airborne || wide, w);
    if (alien) {
      // The alien's head is its body: the head pivot stays put (it may have been a zombie before).
      this.headPivot.rotation.set(0, 0, 0);
      this.headPivot.position.y = f.headY;
      this.animateHorns(state, dt, speed);
    } else {
      this.animateHead(state, dt, w, idle);
    }

    // Contact shadow stays on the ground and shrinks with height while jumping.
    const height = Math.max(0, state.position.y - state.ground);
    const shadowScale = (0.95 - bob * 2) * (1 - Math.min(0.45, height * 0.35));
    this.shadowBlob.position.y = 0.012 - height;
    this.shadowBlob.scale.set(shadowScale, shadowScale, 1);
    if (this.teamMarker?.visible) this.teamMarker.position.y = 0.022 - height;
  }

  /** Blends the current gesture over the pose computed so far; ends a non-looping one. */
  private applyGesture(dt: number): void {
    const def = GESTURES[this.gesture!];
    this.gestureT += dt;
    if (this.gestureT >= def.duration) {
      if (this.gestureLoop) this.gestureT %= def.duration;
      else {
        this.gesture = null;
        return;
      }
    }
    const t = this.gestureT;
    const w = smooth(0, 0.18, t) * (this.gestureLoop ? 1 : 1 - smooth(def.duration - 0.25, def.duration, t));
    const p = this.gesturePose;
    def.pose(t, p);
    this.armL.rotation.x += (p.armLx - this.armL.rotation.x) * w;
    this.armL.rotation.z += (p.armLz - this.armL.rotation.z) * w;
    this.armR.rotation.x += (p.armRx - this.armR.rotation.x) * w;
    this.armR.rotation.z += (p.armRz - this.armR.rotation.z) * w;
    this.legL.rotation.x += (p.legLx - this.legL.rotation.x) * w;
    this.legR.rotation.x += (p.legRx - this.legR.rotation.x) * w;
    this.scaled.position.y += p.bodyY * w;
    this.bodyPivot.rotation.x += p.bodyRx * w;
    this.bodyPivot.rotation.y += p.bodyRy * w;
    this.bodyPivot.rotation.z += p.bodyRz * w;
    const q = p.squash * w;
    this.bodyPivot.scale.y -= 0.13 * q;
    this.bodyPivot.scale.x += 0.08 * q;
    this.bodyPivot.scale.z += 0.08 * q;
  }

  /** Energy Pulse: both hands draw back, then thrust forward together; the orb swells and leaves. */
  private pulsePose(u: number): void {
    const k = smooth(0, 0.12, u) * (1 - smooth(0.72, 1, u));
    const arm = curve(K_PULSE_ARM, u);
    const splay = curve(K_PULSE_SPLAY, u);
    this.armR.rotation.x += (arm - this.armR.rotation.x) * k;
    this.armR.rotation.z += (-splay - this.armR.rotation.z) * k;
    this.armL.rotation.x += (arm - this.armL.rotation.x) * k;
    this.armL.rotation.z += (splay - this.armL.rotation.z) * k;
    this.bodyPivot.rotation.x += curve(K_PULSE_LEAN, u);
    const st = curve(K_PULSE_STRETCH, u);
    this.bodyPivot.scale.z += 0.1 * st;
    this.bodyPivot.scale.y -= 0.04 * st;
    this.bodyPivot.scale.x -= 0.02 * st;
    // The orb swells during the wind-up, is gone with the pulse and pops back at the end.
    const orb = curve(K_PULSE_ORB, u);
    if (this.held === 'orb' && this.swap >= 1) {
      this.orbPivot.scale.setScalar(Math.max(0.001, orb));
      this.orbPivot.visible = orb > 0.01 && this.showHeldItem;
    }
  }

  /** Zombie Swipe: an oversized arm winds back and sweeps across the front. */
  private swipePose(u: number): void {
    const k = smooth(0, 0.15, u) * (1 - smooth(0.75, 1, u));
    this.armR.rotation.x += (0 - this.armR.rotation.x) * k;
    this.armR.rotation.y = curve(K_SWIPE_SWEEP, u) * k;
    this.armR.rotation.z += (curve(K_SWIPE_SIDE, u) - this.armR.rotation.z) * k;
    this.armR.scale.setScalar(curve(K_SWIPE_SCALE, u));
    this.bodyPivot.rotation.y = curve(K_SWIPE_TWIST, u);
    this.bodyPivot.rotation.x += curve(K_SWIPE_LEAN, u);
    this.bodyPivot.position.y += curve(K_SWIPE_HOP, u);
    // The free arm flails out for balance.
    this.armL.rotation.z += 0.7 * k;
    this.armL.rotation.x += (-0.5 - this.armL.rotation.x) * k * 0.6;
  }

  /** Zombie Stomp: bounce, slam, squash. Returns true around the landing (a squint). */
  private stompPose(t: number): boolean {
    if (t < STOMP_LAND) {
      const u = t / STOMP_LAND;
      // A quick crouch, then up and down in an arc.
      const crouch = 1 - smooth(0, 0.18, u);
      const hop = Math.sin(Math.max(0, (u - 0.12) / 0.88) * Math.PI) * 0.42;
      this.scaled.position.y = hop;
      this.bodyPivot.scale.y -= 0.12 * crouch * smooth(0, 0.08, u);
      const up = smooth(0.1, 0.45, u);
      this.armL.rotation.z += (2.4 - this.armL.rotation.z) * up;
      this.armR.rotation.z += (-2.4 - this.armR.rotation.z) * up;
      this.armL.rotation.x += (-0.3 - this.armL.rotation.x) * up;
      this.armR.rotation.x += (-0.3 - this.armR.rotation.x) * up;
      this.legL.rotation.x = -0.5 * up;
      this.legR.rotation.x = 0.25 * up;
      this.bodyPivot.scale.y += 0.1 * up * (1 - u);
      return false;
    }
    // Landing: a heavy squash with a wobble, arms slammed down and out.
    const v = (t - STOMP_LAND) / (STOMP_TIME - STOMP_LAND);
    const q = (1 - v) * (1 - v) * Math.cos(v * Math.PI * 3);
    this.bodyPivot.scale.y -= 0.22 * q;
    this.bodyPivot.scale.x += 0.13 * q;
    this.bodyPivot.scale.z += 0.13 * q;
    this.bodyPivot.position.y -= 0.05 * Math.max(0, q);
    const slam = 1 - smooth(0.3, 1, v);
    this.armL.rotation.z += (1.25 - this.armL.rotation.z) * slam;
    this.armR.rotation.z += (-1.25 - this.armR.rotation.z) * slam;
    return v < 0.4;
  }

  /** Alien extras: a springy idle bounce and a squash on every footfall. */
  private alienPose(w: number, sp: number, idle: number): void {
    const b = Math.sin(this.time * 3.6);
    this.bodyPivot.position.y += (0.5 + 0.5 * b) * 0.024 * idle;
    this.bodyPivot.scale.y += 0.032 * b * idle;
    this.bodyPivot.scale.x -= 0.016 * b * idle;
    this.bodyPivot.scale.z -= 0.016 * b * idle;
    // Footfall: squash at the bottom of each bounce, stretch at the top.
    const c = Math.abs(Math.cos(this.phase));
    const foot = ((1 - c) ** 4 * 0.07 - c * c * 0.025) * w * (1 + 0.5 * sp);
    this.bodyPivot.scale.y -= foot;
    this.bodyPivot.scale.x += foot * 0.5;
    this.bodyPivot.scale.z += foot * 0.5;
    // A happy little wave after standing still for a while.
    if (this.idleTime > 4) {
      const cyc = (this.idleTime - 4) % 9;
      if (cyc < 2.2) {
        const env = Math.sin((cyc / 2.2) * Math.PI);
        const e = Math.min(1, env * 1.6);
        this.armL.rotation.z = this.armL.rotation.z + e * 2.1 + Math.sin(this.time * 11) * 0.28 * e;
      }
    }
  }

  /** Zombie extras: a tilted stance, the left arm reaching forward, the right one dangling. */
  private zombiePose(w: number, sp: number, idle: number, dt: number): void {
    const ph = this.phase;
    // Left arm: the classic zombie reach while walking (with a floppy bounce), relaxed when still.
    this.armL.rotation.x = -(0.25 * idle + (1.05 + 0.25 * sp) * w) + Math.sin(ph * 2) * 0.12 * w;
    this.armL.rotation.z = 0.12 + 0.06 * Math.sin(this.time * 1.3) * idle;
    // Right arm: dangles and swings loosely, a beat behind the legs.
    this.armR.rotation.x = Math.sin(ph - 0.7) * 0.7 * w + Math.sin(this.time * 1.1) * 0.05 * idle;
    this.armR.rotation.z = -(0.14 + 0.08 * Math.abs(Math.sin(ph)) * w);
    // Knock-kneed stiff steps and a slight twist with each one.
    this.legL.rotation.z = 0.05 * w;
    this.legR.rotation.z = -0.05 * w;
    this.bodyPivot.rotation.y = Math.sin(ph) * 0.1 * w;
    // A permanent slight lean to one side while standing.
    this.bodyPivot.rotation.z += 0.04 * idle;
    // Arms flop outward after a landing.
    this.flop = Math.max(0, this.flop - dt * 2.5);
    if (this.flop > 0) {
      const k = Math.sin(this.flop * Math.PI) * this.flop;
      this.armL.rotation.z += 1.1 * k;
      this.armR.rotation.z -= 1.1 * k;
    }
    // Idle: now and then a slow head scratch with the free (left) hand.
    if (this.idleTime > 5) {
      const cyc = (this.idleTime - 5) % 11;
      if (cyc < 2.6) {
        const e = Math.min(1, Math.sin((cyc / 2.6) * Math.PI) * 1.7);
        this.armL.rotation.x += (-2.75 - this.armL.rotation.x) * e;
        this.armL.rotation.z += (0.75 + Math.sin(this.time * 14) * 0.12 - this.armL.rotation.z) * e;
      }
    }
  }

  /** Eyelids, gaze and brows (both species). */
  private animateFace(dt: number, squint: boolean, airborne: boolean, w: number): void {
    const alien = this.look.species === 'alien';
    // Gaze (alien iris): little glances around when still, a look ahead when moving.
    this.nextGaze -= dt;
    if (this.nextGaze <= 0) {
      this.nextGaze = 0.8 + Math.random() * 2.2;
      this.gazeTargetX = (Math.random() - 0.5) * 0.5 * (1 - w);
      this.gazeTargetY = (Math.random() - 0.5) * 0.3 * (1 - w) - 0.08 * w;
    }
    const gy = airborne ? -0.22 : this.gazeTargetY;
    this.gazeX = damp(this.gazeX, this.gazeTargetX, 18, dt);
    this.gazeY = damp(this.gazeY, gy, 18, dt);
    if (this.iris) this.iris.rotation.set(this.gazeY, this.gazeX, 0);

    for (const l of this.lids) {
      const closing = this.blinkAge >= l.lag && this.blinkAge < l.lag + BLINK_TIME;
      let x = l.rest;
      if (l.lower) {
        // Lower lid: rises when squinting, drops when the eye opens wide.
        if (squint) x = 0.38;
        else if (airborne) x = 0.95;
        if (closing) x = 0.0;
      } else {
        if (airborne) x = LID_WIDE + 0.15 * (alien ? 0 : 1);
        if (squint) x = alien ? -0.08 : 0.25;
        if (closing) x = LID_CLOSED;
      }
      l.mesh.rotation.x = damp(l.mesh.rotation.x, x, closing ? 60 : 20, dt);
      // The alien's lid is tilted a little (a cheeky look).
      l.mesh.rotation.z = alien && !l.lower ? -0.17 : 0;
    }

    // Brows: up when airborne, down and in when squinting; the alien's one a little tilted.
    this.brows.forEach((b, i) => {
      const rest = this.browRest[i];
      const up = airborne ? 0.03 : squint ? -0.018 : 0;
      b.position.y = damp(b.position.y, rest.y + up, 14, dt);
      const tilt = alien ? -0.1 + (squint ? 0.12 : 0) : (i === 0 ? 0.04 : -0.04) + Math.sin(this.time * 0.7 + i) * 0.03;
      b.rotation.z = damp(b.rotation.z, tilt, 10, dt);
    });
  }

  /** Alien horns: springy, they lag behind the body's bounces and jumps and sway when turning. */
  private animateHorns(state: PlayerState, dt: number, speed: number): void {
    const by = state.position.y + this.bodyPivot.position.y * CHARACTER_SCALE;
    const step = Math.min(dt, 1 / 30);
    if (!Number.isNaN(this.lastBodyY) && dt > 0) {
      const vy = (by - this.lastBodyY) / dt;
      const ay = Math.max(-60, Math.min(60, (vy - this.lastBodyVy) / dt));
      const ax = Math.max(-40, Math.min(40, (speed - this.lastSpeed) / dt));
      const yawRate = Number.isNaN(this.lastYaw) ? 0 : Math.atan2(Math.sin(state.yaw - this.lastYaw), Math.cos(state.yaw - this.lastYaw)) / dt;
      const g = this.hornParams.gain;
      for (let i = 0; i < 2; i++) {
        const side = i === 0 ? 1 : -1;
        this.hornZ[i].v += ay * 0.012 * g * step * 30;
        this.hornX[i].v += -ax * 0.01 * g * step * 30;
        this.hornZ[i].v += side * yawRate * 0.02 * g * step * 30;
      }
      this.lastBodyVy = vy;
    }
    this.lastBodyY = by;
    this.lastSpeed = speed;
    this.lastYaw = state.yaw;
    const { stiffness: k, damping: c } = this.hornParams;
    // Two half steps keep the stiffer springs stable at low frame rates.
    const h = Math.min(dt, 0.05) / 2;
    for (let i = 0; i < 2; i++) {
      for (let n = 0; n < 2; n++) {
        spring(this.hornZ[i], k, c, h);
        spring(this.hornX[i], k, c, h);
      }
      this.hornZ[i].x = Math.max(-0.6, Math.min(0.6, this.hornZ[i].x));
      this.hornX[i].x = Math.max(-0.5, Math.min(0.5, this.hornX[i].x));
      const side = i === 0 ? 1 : -1;
      // Positive hornZ flops the horn outward; the idle bounce gives a gentle sway too.
      const idleSway = Math.sin(this.time * 3.6 - 0.6) * 0.04;
      this.hornPivots[i].rotation.set(this.hornX[i].x, 0, -side * (this.hornZ[i].x + idleSway));
    }
  }

  /** Zombie head: tilted, springy and wobbly, with the odd shake, nod or look around when idle. */
  private animateHead(state: PlayerState, dt: number, w: number, idle: number): void {
    const yawRate = Number.isNaN(this.lastYaw) || dt <= 0 ? 0 : Math.atan2(Math.sin(state.yaw - this.lastYaw), Math.cos(state.yaw - this.lastYaw)) / dt;
    this.lastYaw = state.yaw;
    this.headRoll.v += -yawRate * 0.6 * Math.min(dt, 0.05);
    // Idle antics: a head shake, a big nod or a look around, every few seconds.
    this.nextAntic -= dt * idle;
    if (this.nextAntic <= 0) {
      this.nextAntic = 4 + Math.random() * 4;
      this.anticKind = Math.floor(Math.random() * 3);
      this.anticT = 0;
      this.antic = 1;
      if (this.anticKind === 0) this.headRoll.v += 6;
      if (this.anticKind === 1) this.headPitch.v += 3.5;
    }
    let lookYaw = 0;
    if (this.antic > 0) {
      this.anticT += dt;
      if (this.anticKind === 2) {
        const u = this.anticT / 2.4;
        lookYaw = Math.sin(Math.min(1, u) * Math.PI * 2) * 0.55 * Math.sin(Math.min(1, u) * Math.PI);
      }
      if (this.anticT > 2.4 || idle < 0.5) this.antic = 0;
    }
    const h = Math.min(dt, 0.05) / 2;
    for (let n = 0; n < 2; n++) {
      spring(this.headRoll, 55, 4.5, h);
      spring(this.headPitch, 70, 6, h);
      spring(this.headDrop, 160, 9, h);
    }
    this.headRoll.x = Math.max(-0.45, Math.min(0.45, this.headRoll.x));
    this.headPitch.x = Math.max(-0.4, Math.min(0.5, this.headPitch.x));
    this.headDrop.x = Math.max(-0.08, Math.min(0.05, this.headDrop.x));
    const f = FRAMES.zombie;
    // Resting tilt to one side; a little nod with each step; the springs on top.
    const tilt = 0.12 + Math.sin(this.time * 0.9) * 0.04 * idle;
    this.headPivot.rotation.set(
      this.headPitch.x + Math.abs(Math.sin(this.phase)) * 0.06 * w - 0.04 * w,
      lookYaw + Math.sin(this.phase) * 0.08 * w,
      tilt + this.headRoll.x,
    );
    this.headPivot.position.y = f.headY + this.headDrop.x;
  }
}
