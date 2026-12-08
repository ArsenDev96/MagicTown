import type { SpeciesId } from '../../../shared/cosmetics.ts';

/**
 * Species proportions (Phase 3.12), in metres before CHARACTER_SCALE, shared by the procedural
 * characters (alienRig.ts, zombieRig.ts), their animation and the cosmetic accessories.
 *
 * Frames:
 * - Body-local (the character's `bodyPivot`): origin at the bottom of the body (the alien's round
 *   body; the zombie's torso), +Y up, the face looking along +Z, the character's left at +X.
 * - Head-local (the `headPivot`, a child of the body pivot at HEAD_Y): the alien's head is its body
 *   (HEAD_Y = 0, so both frames coincide); the zombie's head sits on its neck.
 *
 * Both species have the same collision and the same gameplay; only these visuals differ.
 */

export const CHARACTER_SCALE = 1.15;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Superellipse half-profile: radius at u ∈ [0, 1] from the widest point to a pole. */
const superR = (u: number, p: number) => Math.pow(Math.max(0, 1 - Math.pow(clamp01(u), p)), 1 / p);

/** Smooth interpolation through (x, y) points, ascending in x (cubic Hermite, Catmull–Rom tangents). */
function smoothCurve(points: readonly (readonly [number, number])[]): (x: number) => number {
  const n = points.length;
  return (x: number) => {
    if (x <= points[0][0]) return points[0][1];
    if (x >= points[n - 1][0]) return points[n - 1][1];
    let i = 0;
    while (i < n - 2 && x > points[i + 1][0]) i++;
    const [x0, y0] = points[i], [x1, y1] = points[i + 1];
    const t = (x - x0) / (x1 - x0);
    const slope = (a: number, b: number) => (points[b][1] - points[a][1]) / (points[b][0] - points[a][0]);
    const m0 = (i > 0 ? slope(i - 1, i + 1) : slope(i, i + 1)) * (x1 - x0);
    const m1 = (i < n - 2 ? slope(i, i + 2) : slope(i, i + 1)) * (x1 - x0);
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * m1;
  };
}

// --- Alien ---------------------------------------------------------------------------

/**
 * The alien (Phase 3.12.1): a squat, wide, rounded body (wider than an egg, a soft flat-ish
 * bottom and a full dome), one big eye nestled in a socket rim that is part of the body, a wide
 * grin with puffed cheeks below it, two short thick horns on the upper sides, short chunky arms
 * and legs with big round feet.
 */
export const ALIEN = {
  /** Body pivot height above the feet; hip height (legs hang from here, inside the body). */
  baseY: 0.13,
  hipY: 0.17,
  hipX: 0.13,
  /** Body height and widest radius (at widestT of the height). */
  height: 0.74,
  radius: 0.39,
  widestT: 0.4,
  /** The eye: centre height, eyeball radius, how deep it sits in its socket. */
  eye: { y: 0.478, r: 0.175, inset: 0.088 },
  /** The socket rim round the eye: its height above the body and width. */
  socket: { lift: 0.026, width: 0.1 },
  /** The mouth: centre height and half width (m, across the front). */
  mouth: { y: 0.258, halfWidth: 0.2 },
  /** Where noses, moustaches and beards go (below the eye, around the mouth). */
  noseY: 0.292,
  /** Shoulders: height, sideways distance of the arm pivot (inside the body); hand down the arm. */
  shoulderY: 0.215,
  shoulderX: 0.335,
  handY: -0.125,
  /** Horn roots (left side; mirrored for the right), a little inside the body. */
  hornRoot: { x: 0.232, y: 0.62, z: 0.08 },
} as const;

/** Alien body radius at body-local height y, before the face is sculpted (rotationally symmetric). */
export function alienR(y: number): number {
  const t = y / ALIEN.height;
  const c = ALIEN.widestT;
  if (t <= c) return ALIEN.radius * superR((c - t) / c, 2.7);
  return ALIEN.radius * superR((t - c) / (1 - c), 2.05);
}

/** Smile cheeks: where they puff out (left side; mirrored) and by how much. */
const CHEEK = { x: 0.19, y: 0.29, r: 0.06, lift: 0.016 };

/**
 * Outward offset of the body surface at (azimuth, height): the socket rim round the eye and the
 * puffed cheeks at the smile's corners, on the front only.
 */
export function alienSculpt(az: number, y: number): number {
  if (Math.abs(az) > 1.5) return 0;
  const r = alienR(y);
  const x = az * r; // distance across the surface, roughly
  const E = ALIEN.eye, S = ALIEN.socket;
  // Socket: flat under the eyeball (hidden by it), falling off softly outside it.
  const rim = Math.sqrt(E.r * E.r - E.inset * E.inset) + 0.006;
  const d = Math.hypot(x, (y - E.y) * 1.05);
  let off = S.lift * (d < rim ? 1 : Math.exp(-(((d - rim) / S.width) ** 2)));
  for (const s of [-1, 1]) {
    const dc = Math.hypot(x - s * CHEEK.x, y - CHEEK.y);
    off += CHEEK.lift * Math.exp(-((dc / CHEEK.r) ** 2));
  }
  return off;
}

/** Radius of the sculpted body surface at (azimuth, height). */
export const alienSurfaceR = (az: number, y: number) => alienR(y) + alienSculpt(az, y);

/** Front surface of the alien at (x, y): z of the sculpted body (0 outside its outline). */
export function alienFrontZ(x: number, y: number): number {
  const r0 = alienR(y);
  if (r0 <= 0) return 0;
  let az = Math.asin(Math.max(-1, Math.min(1, x / r0)));
  for (let i = 0; i < 5; i++) {
    const rho = alienSurfaceR(az, y);
    if (Math.abs(x) >= rho) return 0;
    az = Math.asin(x / rho);
  }
  return Math.cos(az) * alienSurfaceR(az, y);
}

/** Centre of the alien's eyeball (body-local). */
export function alienEyeCenter(): { x: number; y: number; z: number } {
  return { x: 0, y: ALIEN.eye.y, z: alienR(ALIEN.eye.y) + ALIEN.socket.lift - ALIEN.eye.inset };
}

/** Outer surface in front at (x, y): the eyeball where it bulges out of the body, else the body. */
export function alienFaceZ(x: number, y: number): number {
  const e = alienEyeCenter();
  const d2 = ALIEN.eye.r * ALIEN.eye.r - x * x - (y - e.y) * (y - e.y);
  const eyeZ = d2 > 0 ? e.z + Math.sqrt(d2) : 0;
  return Math.max(alienFrontZ(x, y), eyeZ);
}

// --- Zombie --------------------------------------------------------------------------

/**
 * The zombie (Phase 3.12.1): an oversized, sculpted, slightly lopsided head (a fuller jaw and a
 * muzzle, a brow ridge, a bulge on one side of the cranium, a chin a little off centre) on a short
 * neck and a compact torso; two mismatched eyes in soft sockets, a small nose set into the face,
 * a lopsided grin with a puffed cheek; short arms and legs, a jacket and round cartoon boots.
 */
export const ZOMBIE = {
  baseY: 0.185,
  hipY: 0.2,
  hipX: 0.086,
  /** Torso height (body-local; the neck rises out of its top). */
  torsoH: 0.33,
  /** Neck joint: the head pivot's height on the torso. */
  headY: 0.325,
  /** Head (head-local): centre height and radii of the base ellipsoid it is sculpted from. */
  head: { y: 0.3, r: 0.298, ry: 0.288, rz: 0.268 },
  /** Eyes (head-local): left (+X) big and wide open, right small, lower and sleepy. */
  eyes: [
    { x: 0.112, y: 0.352, r: 0.1 },
    { x: -0.107, y: 0.33, r: 0.079 },
  ],
  nose: { x: 0.006, y: 0.272, r: 0.05 },
  mouth: { y: 0.198, halfWidth: 0.148 },
  /** Ears: height on the sides of the head (head-local). */
  ear: { y: 0.29 },
  /** Neck radius (skin, between the collar and the head). */
  neckR: 0.072,
  shoulderY: 0.226,
  shoulderX: 0.17,
  handY: -0.2,
  /** Jacket thickness over the torso (clothing sits on top of it). */
  jacket: 0.02,
} as const;

/** Zombie torso radius at body-local height y: hips, a little belly, rounded shoulders, the neck. */
export const zombieTorsoR = smoothCurve([
  [0, 0.105], [0.031, 0.152], [0.098, 0.176], [0.17, 0.177], [0.226, 0.17], [0.268, 0.148], [0.3, 0.104], [0.33, 0.074],
]);

const gauss = (d: number, w: number) => Math.exp(-((d / w) ** 2));
/** Shortest angle between two azimuths. */
const dAz = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/** Eye directions (azimuth, elevation) from the head's centre, from the base ellipsoid. */
const EYE_DIRS = ZOMBIE.eyes.map((e) => {
  const H = ZOMBIE.head;
  const dy = (e.y - H.y) / H.ry, dx = e.x / H.r;
  const dz = Math.sqrt(Math.max(0, 1 - dx * dx - dy * dy));
  return { az: Math.atan2(dx * H.r, dz * H.rz), el: Math.asin(Math.max(-1, Math.min(1, dy))), w: e.r / H.r };
});
const MOUTH_EL = Math.asin((ZOMBIE.mouth.y - ZOMBIE.head.y) / ZOMBIE.head.ry);

/**
 * Head radius from its centre in the direction (azimuth, elevation): the base ellipsoid (fuller
 * below the middle, the jaw) plus sculpting. Not symmetric: the lopsided bits are on purpose.
 */
export function zombieHeadRho(az: number, el: number): number {
  const H = ZOMBIE.head;
  const ce = Math.cos(el), dx = Math.sin(az) * ce, dy = Math.sin(el), dz = Math.cos(az) * ce;
  const jaw = 1 + 0.13 * Math.max(0, -dy) * (1 - 0.3 * Math.max(0, dz));
  const base = 1 / Math.sqrt((dx / (H.r * jaw)) ** 2 + (dy / H.ry) ** 2 + (dz / H.rz) ** 2);
  let off = 0;
  // Muzzle: the mouth and nose area comes forward; the chin a little off centre.
  off += 0.064 * gauss(az, 0.52) * gauss(el - (MOUTH_EL + 0.06), 0.34);
  // The forehead slopes back a little above the brow ridge.
  off -= 0.016 * gauss(az, 0.8) * gauss(el - 0.95, 0.3);
  off += 0.022 * gauss(az - 0.08, 0.32) * gauss(el + 0.84, 0.2);
  // Brow ridge over both eyes, heavier over the big one.
  off += (0.022 + 0.008 * Math.max(0, Math.sin(az))) * gauss(az, 0.75) * gauss(el - 0.47, 0.13);
  // Lopsided cranium: a bulge high on the left, a flatter right temple, a flatter back.
  off += 0.04 * gauss(dAz(az, 0.8), 0.75) * gauss(el - 0.72, 0.42);
  off -= 0.018 * gauss(dAz(az, -1.25), 0.45) * gauss(el - 0.3, 0.35);
  // The back: a rounded crown over a narrower nape, so the neck reads from behind and the side.
  off += 0.016 * gauss(dAz(az, Math.PI), 1.0) * gauss(el - 0.45, 0.4);
  off -= 0.034 * gauss(dAz(az, Math.PI), 1.1) * gauss(el + 0.45, 0.42);
  // Puffed cheek under the grin's high (left) corner, a softer one on the right.
  off += 0.02 * gauss(az - 0.52, 0.24) * gauss(el - (MOUTH_EL + 0.13), 0.2);
  off += 0.009 * gauss(az + 0.5, 0.24) * gauss(el - (MOUTH_EL + 0.06), 0.2);
  // Soft sockets for the eyes and little bags under them.
  for (const e of EYE_DIRS) {
    off -= 0.016 * gauss(az - e.az, e.w * 1.15) * gauss(el - e.el, e.w * 1.15);
    off += 0.006 * gauss(az - e.az, e.w * 0.9) * gauss(el - (e.el - e.w * 1.15), e.w * 0.32);
  }
  return base + off;
}

/** Point on the head (head-local) in the direction (azimuth, elevation), `out` m further out. */
export function zombieHeadPoint(az: number, el: number, out = 0): { x: number; y: number; z: number } {
  const r = zombieHeadRho(az, el) + out;
  const ce = Math.cos(el);
  return { x: Math.sin(az) * ce * r, y: ZOMBIE.head.y + Math.sin(el) * r, z: Math.cos(az) * ce * r };
}

/** True when the head-local point is inside the head. */
function insideHead(x: number, y: number, z: number): boolean {
  const dy = y - ZOMBIE.head.y;
  const d = Math.hypot(x, dy, z);
  if (d < 1e-6) return true;
  return d < zombieHeadRho(Math.atan2(x, z), Math.asin(dy / d));
}

/** Front surface of the zombie head at (x, y) (head-local); 0 outside its outline. */
export function zombieHeadFrontZ(x: number, y: number): number {
  let hi = 0.5, lo = 0.5;
  for (let z = 0.5; z >= -0.05; z -= 0.01) {
    if (insideHead(x, y, z)) {
      lo = z;
      break;
    }
    hi = z;
  }
  if (lo === 0.5) return 0;
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2;
    if (insideHead(x, y, m)) lo = m;
    else hi = m;
  }
  return Math.max(0, lo);
}

/** Widest horizontal radius of the head at head-local height y (an envelope for wrapped items). */
const HEAD_R_TABLE: number[] = [];
const HR_N = 96;
function headRTable(): number[] {
  if (HEAD_R_TABLE.length) return HEAD_R_TABLE;
  const H = ZOMBIE.head;
  for (let i = 0; i <= HR_N; i++) {
    const y = H.y - H.ry * 1.15 + (i / HR_N) * H.ry * 2.3;
    let best = 0;
    for (let k = 0; k < 32; k++) {
      const az = (k / 32) * Math.PI * 2;
      const sx = Math.sin(az), sz = Math.cos(az);
      let lo = 0, hi = 0.5;
      if (!insideHead(0, y, 0)) continue;
      for (let j = 0; j < 22; j++) {
        const m = (lo + hi) / 2;
        if (insideHead(sx * m, y, sz * m)) lo = m;
        else hi = m;
      }
      best = Math.max(best, lo);
    }
    HEAD_R_TABLE.push(best);
  }
  return HEAD_R_TABLE;
}

/** Zombie head radius at head-local height y: the widest point round the head (0 outside it). */
export function zombieHeadR(y: number): number {
  const H = ZOMBIE.head, T = headRTable();
  const t = ((y - (H.y - H.ry * 1.15)) / (H.ry * 2.3)) * HR_N;
  if (t <= 0 || t >= HR_N) return 0;
  const i = Math.floor(t), f = t - i;
  return T[i] + (T[i + 1] - T[i]) * f;
}

/** Top of the head (head-local y). */
export const zombieHeadTop = () => ZOMBIE.head.y + zombieHeadRho(0, Math.PI / 2);

/** Eyeball centre (head-local) of zombie eye i (0 = left, big; 1 = right, small): set into its socket. */
export function zombieEyeCenter(i: 0 | 1): { x: number; y: number; z: number; r: number } {
  const e = ZOMBIE.eyes[i];
  return { x: e.x, y: e.y, z: zombieHeadFrontZ(e.x, e.y) - e.r * 0.42, r: e.r };
}

// --- Per-species summary -------------------------------------------------------------

export interface SpeciesFrame {
  baseY: number;
  hipY: number;
  hipX: number;
  shoulderY: number;
  shoulderX: number;
  handY: number;
  /** Head pivot height on the body pivot (0: the head is the body). */
  headY: number;
  /** Height of the character's top above the feet without accessories (m, after scaling). */
  top: number;
}

export const FRAMES: Record<SpeciesId, SpeciesFrame> = {
  alien: {
    baseY: ALIEN.baseY, hipY: ALIEN.hipY, hipX: ALIEN.hipX,
    shoulderY: ALIEN.shoulderY, shoulderX: ALIEN.shoulderX, handY: ALIEN.handY,
    headY: 0,
    top: (ALIEN.baseY + 0.9) * CHARACTER_SCALE, // horn tips (≈ 0.84), with room for the bouncy stretch
  },
  zombie: {
    baseY: ZOMBIE.baseY, hipY: ZOMBIE.hipY, hipX: ZOMBIE.hipX,
    shoulderY: ZOMBIE.shoulderY, shoulderX: ZOMBIE.shoulderX, handY: ZOMBIE.handY,
    headY: ZOMBIE.headY,
    top: (ZOMBIE.baseY + ZOMBIE.headY + ZOMBIE.head.y + ZOMBIE.head.ry + 0.06) * CHARACTER_SCALE, // hair
  },
};
